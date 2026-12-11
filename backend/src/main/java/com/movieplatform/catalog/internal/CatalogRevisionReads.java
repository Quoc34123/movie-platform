package com.movieplatform.catalog.internal;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.IntConsumer;
import java.util.function.LongSupplier;

/** Shares only a query sealed after every participant registered; never caches a revision. */
final class CatalogRevisionReads {
    enum Failure { CAPACITY, ADMISSION_DEADLINE, ADMISSION_INTERRUPTED, QUERY_DEADLINE, QUERY_INTERRUPTED }
    static final class Rejected extends RuntimeException {
        private final Failure failure;
        Rejected(Failure failure) { this.failure=failure; }
        Failure failure() { return failure; }
    }
    private sealed interface Status permits State,Outcome {}
    private enum State implements Status { PENDING, ADMITTED, CANCELLED }
    private record Outcome(long revision,Throwable error) implements Status {}
    private static final class Call {
        final long deadline;
        final long admissionDeadline;
        boolean leader;
        final AtomicReference<Status> state=new AtomicReference<>(State.PENDING);
        final Semaphore signal=new Semaphore(0);
        Call(long deadline,long admissionDeadline) { this.deadline=deadline; this.admissionDeadline=admissionDeadline; }
    }
    private final ReentrantLock monitor=new ReentrantLock(true);
    private final ConcurrentLinkedQueue<Call> pending=new ConcurrentLinkedQueue<>();
    private final LongSupplier query;
    private final IntConsumer shared;
    private final Semaphore readers;
    private final int maximumReaders;
    private final long admissionNanos;
    private final LongSupplier clock;
    private final AtomicBoolean querying=new AtomicBoolean();

    CatalogRevisionReads(LongSupplier query,IntConsumer shared,int maximumReaders,Duration admissionBudget) {
        this(query,shared,maximumReaders,admissionBudget,System::nanoTime);
    }
    CatalogRevisionReads(LongSupplier query,IntConsumer shared,int maximumReaders,Duration admissionBudget,LongSupplier clock) {
        this.query=Objects.requireNonNull(query); this.shared=Objects.requireNonNull(shared);
        this.clock=Objects.requireNonNull(clock);
        if(maximumReaders<1 || admissionBudget.isNegative() || admissionBudget.isZero()) throw new IllegalArgumentException("Invalid revision admission policy");
        this.readers=new Semaphore(maximumReaders); this.maximumReaders=maximumReaders;
        this.admissionNanos=admissionBudget.toNanos();
    }

    long read(long deadline) {
        long started=clock.getAsLong();
        if(Thread.currentThread().isInterrupted()) throw new Rejected(Failure.ADMISSION_INTERRUPTED);
        if(started>=deadline) throw new Rejected(Failure.ADMISSION_DEADLINE);
        if(!readers.tryAcquire()) throw new Rejected(Failure.CAPACITY);
        Call call=new Call(deadline,Math.min(deadline,started+admissionNanos));
        try {
            while(!enter(call)) { /* Registration has no admission transition until queued. */ }
            try { checkPendingDeadline(call); pending.add(call); }
            finally { monitor.unlock(); }
            for(;;) {
                if(Thread.currentThread().isInterrupted()) throw interrupted(call);
                rejectExpired(call);
                Status state=call.state.get();
                if(state instanceof Outcome outcome) {
                    rejectExpired(call);
                    return result(outcome);
                }
                if(state==State.PENDING && !querying.get()) {
                    List<Call> batch=null;
                    if(enter(call)) {
                        try {
                            if(call.state.get()==State.PENDING) {
                                long sealedAt=checkPendingDeadline(call);
                                if(querying.compareAndSet(false,true)) {
                                    call.leader=true;
                                    batch=seal(sealedAt);
                                }
                            }
                        } finally { monitor.unlock(); }
                    }
                    if(batch!=null) { execute(batch); continue; }
                }
                // Per-call waits never reacquire the coordination gate on completion or expiry.
                state=call.state.get();
                if(state instanceof Outcome) continue;
                long remaining=(state==State.PENDING ? call.admissionDeadline : call.deadline)-clock.getAsLong();
                if(remaining<=0) continue;
                try { call.signal.tryAcquire(remaining,TimeUnit.NANOSECONDS); }
                catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); throw interrupted(call); }
            }
        } finally {
            call.state.set(State.CANCELLED); pending.remove(call); readers.release();
        }
    }

    private boolean enter(Call call) {
        if(call.state.get()!=State.PENDING) return false;
        long remaining=call.admissionDeadline-clock.getAsLong();
        if(remaining<=0) {
            rejectExpired(call); return false;
        }
        try {
            if(monitor.tryLock(remaining,TimeUnit.NANOSECONDS)) return true;
        } catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); throw interrupted(call); }
        // Another leader may have admitted this call while it was waiting for the gate.
        rejectExpired(call); return false;
    }

    private long checkPendingDeadline(Call call) {
        if(Thread.currentThread().isInterrupted()) throw interrupted(call);
        long now=clock.getAsLong();
        if(now>=call.admissionDeadline) rejectExpired(call);
        return now;
    }

    private void rejectExpired(Call call) {
        for(;;) {
            Status state=call.state.get();
            long now=clock.getAsLong();
            if(state instanceof Outcome && call.leader) return;
            if(now<(state==State.PENDING ? call.admissionDeadline : call.deadline)) return;
            // Admission may race this check; retry against the new phase instead of
            // expiring an admitted caller using its earlier queue deadline.
            if(call.state.compareAndSet(state,State.CANCELLED)) throw new Rejected(state==State.PENDING
                    ? now>=call.deadline ? Failure.ADMISSION_DEADLINE : Failure.CAPACITY
                    : Failure.QUERY_DEADLINE);
        }
    }
    private static Rejected interrupted(Call call) {
        return new Rejected(call.state.getAndSet(State.CANCELLED)==State.PENDING
                ? Failure.ADMISSION_INTERRUPTED : Failure.QUERY_INTERRUPTED);
    }

    private List<Call> seal(long now) {
        var batch=new ArrayList<Call>();
        Call call;
        while((call=pending.poll())!=null) {
            if(now<call.admissionDeadline && call.state.compareAndSet(State.PENDING,State.ADMITTED)) batch.add(call);
            else call.signal.release();
        }
        return batch;
    }

    private void execute(List<Call> batch) {
        long revision=0; Throwable error=null;
        try { if(!batch.isEmpty()) revision=query.getAsLong(); }
        catch(Throwable failure) { error=failure; }
        try {
            Outcome outcome=new Outcome(revision,error);
            for(Call call:batch) {
                call.state.compareAndSet(State.ADMITTED,outcome);
                call.signal.release();
            }
        } finally {
            querying.set(false);
            // Bound traversal even if new readers keep appending while completion wakes peers.
            var waiting=pending.iterator();
            for(int count=0;count<maximumReaders && waiting.hasNext();count++) waiting.next().signal.release();
        }
        if(batch.size()>1) shared.accept(batch.size()-1);
    }

    private static long result(Outcome outcome) {
        if(outcome.error instanceof RuntimeException failure) throw failure;
        if(outcome.error instanceof Error failure) throw failure;
        if(outcome.error!=null) throw new IllegalStateException(outcome.error);
        return outcome.revision;
    }
}
