package com.movieplatform.catalog.internal;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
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
    private static final class Call {
        final long deadline;
        final long admissionDeadline;
        boolean admitted;
        boolean leader;
        boolean completed;
        long revision;
        Throwable error;
        Call(long deadline,long admissionDeadline) { this.deadline=deadline; this.admissionDeadline=admissionDeadline; }
    }
    private final Object monitor=new Object();
    private final List<Call> pending=new ArrayList<>();
    private final LongSupplier query;
    private final IntConsumer shared;
    private final int maximumReaders;
    private final long admissionNanos;
    private final LongSupplier clock;
    private int readers;
    private boolean querying;

    CatalogRevisionReads(LongSupplier query,IntConsumer shared,int maximumReaders,Duration admissionBudget) {
        this(query,shared,maximumReaders,admissionBudget,System::nanoTime);
    }
    CatalogRevisionReads(LongSupplier query,IntConsumer shared,int maximumReaders,Duration admissionBudget,LongSupplier clock) {
        this.query=Objects.requireNonNull(query); this.shared=Objects.requireNonNull(shared);
        this.clock=Objects.requireNonNull(clock);
        if(maximumReaders<1 || admissionBudget.isNegative() || admissionBudget.isZero()) throw new IllegalArgumentException("Invalid revision admission policy");
        this.maximumReaders=maximumReaders; this.admissionNanos=admissionBudget.toNanos();
    }

    long read(long deadline) {
        Call call;
        synchronized(monitor) {
            if(Thread.currentThread().isInterrupted()) throw new Rejected(Failure.ADMISSION_INTERRUPTED);
            long now=clock.getAsLong();
            if(now>=deadline) throw new Rejected(Failure.ADMISSION_DEADLINE);
            if(readers>=maximumReaders) throw new Rejected(Failure.CAPACITY);
            call=new Call(deadline,Math.min(deadline,now+admissionNanos));
            pending.add(call); readers++;
        }
        try {
            for(;;) {
                List<Call> batch;
                synchronized(monitor) {
                    if(Thread.currentThread().isInterrupted()) throw new Rejected(call.admitted ? Failure.QUERY_INTERRUPTED : Failure.ADMISSION_INTERRUPTED);
                    if(call.completed) {
                        // A delayed wakeup must not turn a follower's expired wait into success.
                        // Leaders retain the original physical SQL timeout instead of canceling peers.
                        if(call.admitted && !call.leader && clock.getAsLong()>=call.deadline) throw new Rejected(Failure.QUERY_DEADLINE);
                        return result(call);
                    }
                    long now=clock.getAsLong();
                    long remaining=(call.admitted ? call.deadline : call.admissionDeadline)-now;
                    if(remaining<=0) throw new Rejected(call.admitted ? Failure.QUERY_DEADLINE
                            : now>=call.deadline ? Failure.ADMISSION_DEADLINE : Failure.CAPACITY);
                    if(!querying) {
                        batch=seal(now);
                        call.leader=true;
                        querying=true;
                    } else {
                        try { java.util.concurrent.TimeUnit.NANOSECONDS.timedWait(monitor,remaining); }
                        catch(InterruptedException interrupted) {
                            Thread.currentThread().interrupt();
                            throw new Rejected(call.admitted ? Failure.QUERY_INTERRUPTED : Failure.ADMISSION_INTERRUPTED);
                        }
                        continue;
                    }
                }
                execute(batch);
            }
        } finally {
            synchronized(monitor) { pending.remove(call); readers--; }
        }
    }

    private List<Call> seal(long now) {
        var batch=new ArrayList<Call>();
        for(Call call:pending) {
            if(now>=call.admissionDeadline) {
                call.error=new Rejected(now>=call.deadline ? Failure.ADMISSION_DEADLINE : Failure.CAPACITY);
                call.completed=true;
            } else { call.admitted=true; batch.add(call); }
        }
        pending.clear();
        return batch;
    }

    private void execute(List<Call> batch) {
        long revision=0; Throwable error=null;
        try { revision=query.getAsLong(); }
        catch(Throwable failure) { error=failure; }
        synchronized(monitor) {
            for(Call call:batch) { call.revision=revision; call.error=error; call.completed=true; }
            querying=false; monitor.notifyAll();
        }
        if(batch.size()>1) shared.accept(batch.size()-1);
    }

    private static long result(Call call) {
        if(call.error instanceof RuntimeException failure) throw failure;
        if(call.error instanceof Error failure) throw failure;
        if(call.error!=null) throw new IllegalStateException(call.error);
        return call.revision;
    }
}
