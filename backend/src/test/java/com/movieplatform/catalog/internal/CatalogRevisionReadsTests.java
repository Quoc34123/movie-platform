package com.movieplatform.catalog.internal;

import org.junit.jupiter.api.Test;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

import static org.assertj.core.api.Assertions.*;

class CatalogRevisionReadsTests {
    private static long deadline() { return System.nanoTime()+TimeUnit.SECONDS.toNanos(5); }

    @Test void alreadyInterruptedCallerDoesNotRegisterOrExecuteAQuery() {
        var queries=new AtomicInteger();
        var reads=new CatalogRevisionReads(queries::incrementAndGet,ignored -> {},8,Duration.ofSeconds(1));
        Thread.currentThread().interrupt();
        try {
            assertThatThrownBy(() -> reads.read(deadline())).isInstanceOfSatisfying(CatalogRevisionReads.Rejected.class,
                    e -> assertThat(e.failure()).isEqualTo(CatalogRevisionReads.Failure.ADMISSION_INTERRUPTED));
            assertThat(Thread.currentThread().isInterrupted()).isTrue();
            assertThat(queries.get()).isZero();
        } finally { Thread.interrupted(); }
    }

    @Test void sealsTheNextCohortBeforeQueryAndDoesNotReuseACompletedValue() throws Exception {
        var entered=new CountDownLatch(1); var release=new CountDownLatch(1);
        var queries=new AtomicInteger(); var shared=new AtomicInteger();
        var revision=new AtomicLong(1);
        var reads=new CatalogRevisionReads(() -> {
            int query=queries.incrementAndGet(); long snapshot=revision.get();
            if(query==1) { entered.countDown(); await(release); }
            return snapshot;
        },shared::addAndGet,32,Duration.ofSeconds(2));
        var first=new FutureTask<Long>(() -> reads.read(deadline()));
        Thread.ofVirtual().start(first);
        var followers=new ArrayList<FutureTask<Long>>(); var threads=new ArrayList<Thread>();
        try {
            assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            revision.set(2); // Commit before these later reads begin.
            for(int i=0;i<12;i++) {
                var task=new FutureTask<Long>(() -> reads.read(deadline())); followers.add(task);
                threads.add(Thread.ofVirtual().start(task));
            }
            waiting(threads);
            release.countDown();
            assertThat(first.get(3,TimeUnit.SECONDS)).isEqualTo(1);
            for(var result:followers) assertThat(result.get(3,TimeUnit.SECONDS)).isEqualTo(2);
            assertThat(queries.get()).isEqualTo(2);
            assertThat(shared.get()).isEqualTo(11);
            revision.set(3);
            assertThat(reads.read(deadline())).isEqualTo(3);
            assertThat(queries.get()).isEqualTo(3);
        } finally { release.countDown(); }
    }

    @Test void failedQueryReachesEverySharedCallerAndLaterReadRecovers() throws Exception {
        var queries=new AtomicInteger(); var entered=new CountDownLatch(1); var release=new CountDownLatch(1);
        var failure=new IllegalStateException("fixture query failure");
        var reads=new CatalogRevisionReads(() -> {
            int attempt=queries.incrementAndGet();
            if(attempt==1) { entered.countDown(); await(release); return 1; }
            if(attempt==2) throw failure;
            return 7;
        },ignored -> {},8,Duration.ofSeconds(2));
        var first=new FutureTask<Long>(() -> reads.read(deadline())); Thread.ofVirtual().start(first);
        var results=new ArrayList<FutureTask<Long>>(); var threads=new ArrayList<Thread>();
        try {
            assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            for(int i=0;i<3;i++) {
                var result=new FutureTask<Long>(() -> reads.read(deadline())); results.add(result);
                threads.add(Thread.ofVirtual().start(result));
            }
            waiting(threads); release.countDown();
            assertThat(first.get(2,TimeUnit.SECONDS)).isEqualTo(1);
            for(var result:results) assertThatThrownBy(() -> result.get(2,TimeUnit.SECONDS)).hasCause(failure);
            assertThat(queries.get()).isEqualTo(2);
        } finally { release.countDown(); }
        assertThat(reads.read(deadline())).isEqualTo(7);
    }

    @Test void admittedInterruptionDoesNotCancelOtherParticipants() throws Exception {
        var firstEntered=new CountDownLatch(1); var firstRelease=new CountDownLatch(1);
        var secondEntered=new CountDownLatch(1); var secondRelease=new CountDownLatch(1);
        var leader=new AtomicReference<Thread>(); var queries=new AtomicInteger(); var restored=new AtomicBoolean();
        var reads=new CatalogRevisionReads(() -> {
            if(queries.incrementAndGet()==1) { firstEntered.countDown(); await(firstRelease); return 1; }
            leader.set(Thread.currentThread()); secondEntered.countDown(); await(secondRelease); return 2;
        },ignored -> {},8,Duration.ofSeconds(2));
        var first=new FutureTask<Long>(() -> reads.read(deadline())); Thread.ofVirtual().start(first);
        var tasks=new ArrayList<FutureTask<Object>>(); var threads=new ArrayList<Thread>();
        try {
            assertThat(firstEntered.await(2,TimeUnit.SECONDS)).isTrue();
            for(int i=0;i<3;i++) {
                var task=new FutureTask<Object>(() -> {
                    try { return reads.read(deadline()); }
                    catch(CatalogRevisionReads.Rejected rejected) {
                        restored.set(Thread.currentThread().isInterrupted()); return rejected.failure();
                    }
                });
                tasks.add(task); threads.add(Thread.ofVirtual().start(task));
            }
            waiting(threads); firstRelease.countDown();
            assertThat(secondEntered.await(2,TimeUnit.SECONDS)).isTrue();
            waiting(threads.stream().filter(t -> t!=leader.get()).toList());
            int waiter=threads.getFirst()==leader.get() ? 1 : 0; threads.get(waiter).interrupt();
            assertThat(tasks.get(waiter).get(2,TimeUnit.SECONDS)).isEqualTo(CatalogRevisionReads.Failure.QUERY_INTERRUPTED);
            assertThat(restored.get()).isTrue();
            secondRelease.countDown();
            for(int i=0;i<tasks.size();i++) if(i!=waiter) assertThat(tasks.get(i).get(2,TimeUnit.SECONDS)).isEqualTo(2L);
            assertThat(first.get(2,TimeUnit.SECONDS)).isEqualTo(1);
            assertThat(queries.get()).isEqualTo(2);
        } finally { firstRelease.countDown(); secondRelease.countDown(); }
    }

    @Test void boundsRegisteredReadersAndDoesNotStartAnExpiredQueuedQuery() throws Exception {
        var entered=new CountDownLatch(1); var release=new CountDownLatch(1);
        var queries=new AtomicInteger();
        var reads=new CatalogRevisionReads(() -> {
            queries.incrementAndGet(); entered.countDown(); await(release); return 4;
        },ignored -> {},2,Duration.ofMillis(500));
        var first=new FutureTask<Long>(() -> reads.read(deadline())); Thread.ofVirtual().start(first);
        var queued=new FutureTask<Long>(() -> reads.read(deadline()));
        try {
            assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            var thread=Thread.ofVirtual().start(queued); waiting(List.of(thread));
            assertThatThrownBy(() -> reads.read(deadline())).isInstanceOfSatisfying(CatalogRevisionReads.Rejected.class,
                    e -> assertThat(e.failure()).isEqualTo(CatalogRevisionReads.Failure.CAPACITY));
            assertThatThrownBy(() -> queued.get(2,TimeUnit.SECONDS)).hasCauseInstanceOf(CatalogRevisionReads.Rejected.class);
            release.countDown(); assertThat(first.get(2,TimeUnit.SECONDS)).isEqualTo(4);
            assertThat(queries.get()).isEqualTo(1);
        } finally { release.countDown(); }
        assertThatThrownBy(() -> reads.read(System.nanoTime()-1)).isInstanceOf(CatalogRevisionReads.Rejected.class);
        assertThat(queries.get()).isEqualTo(1);
    }

    @Test void interruptedPendingReaderDetachesAndRestoresInterruptFlag() throws Exception {
        var entered=new CountDownLatch(1); var release=new CountDownLatch(1);
        var queries=new AtomicInteger(); var interrupted=new AtomicBoolean();
        var reads=new CatalogRevisionReads(() -> {
            queries.incrementAndGet(); entered.countDown(); await(release); return 9;
        },ignored -> {},8,Duration.ofSeconds(2));
        var first=new FutureTask<Long>(() -> reads.read(deadline())); Thread.ofVirtual().start(first);
        var pending=new FutureTask<CatalogRevisionReads.Failure>(() -> {
            try { reads.read(deadline()); throw new AssertionError("interrupted read succeeded"); }
            catch(CatalogRevisionReads.Rejected rejected) {
                interrupted.set(Thread.currentThread().isInterrupted()); return rejected.failure();
            }
        });
        try {
            assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            var thread=Thread.ofVirtual().start(pending); waiting(List.of(thread)); thread.interrupt();
            assertThat(pending.get(2,TimeUnit.SECONDS)).isEqualTo(CatalogRevisionReads.Failure.ADMISSION_INTERRUPTED);
            assertThat(interrupted.get()).isTrue();
            release.countDown(); assertThat(first.get(2,TimeUnit.SECONDS)).isEqualTo(9);
            assertThat(queries.get()).isEqualTo(1);
        } finally { release.countDown(); }
    }

    @Test void anAdmittedWaiterCanExpireWithoutCancelingTheSharedQuery() throws Exception {
        var firstEntered=new CountDownLatch(1); var firstRelease=new CountDownLatch(1);
        var secondEntered=new CountDownLatch(1); var secondRelease=new CountDownLatch(1);
        var leader=new AtomicReference<Thread>(); var queries=new AtomicInteger();
        var reads=new CatalogRevisionReads(() -> {
            if(queries.incrementAndGet()==1) { firstEntered.countDown(); await(firstRelease); return 1; }
            leader.set(Thread.currentThread()); secondEntered.countDown(); await(secondRelease); return 2;
        },ignored -> {},8,Duration.ofSeconds(2));
        var first=new FutureTask<Long>(() -> reads.read(deadline())); Thread.ofVirtual().start(first);
        var tasks=new ArrayList<FutureTask<Long>>(); var threads=new ArrayList<Thread>();
        try {
            assertThat(firstEntered.await(2,TimeUnit.SECONDS)).isTrue();
            for(int i=0;i<3;i++) {
                var task=new FutureTask<Long>(() -> reads.read(System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(500)));
                tasks.add(task); threads.add(Thread.ofVirtual().start(task));
            }
            waiting(threads); firstRelease.countDown();
            assertThat(secondEntered.await(2,TimeUnit.SECONDS)).isTrue();
            int waiter=threads.getFirst()==leader.get() ? 1 : 0;
            assertThatThrownBy(() -> tasks.get(waiter).get(2,TimeUnit.SECONDS))
                    .hasCauseInstanceOf(CatalogRevisionReads.Rejected.class)
                    .satisfies(error -> assertThat(((CatalogRevisionReads.Rejected)error.getCause()).failure())
                            .isEqualTo(CatalogRevisionReads.Failure.QUERY_DEADLINE));
            secondRelease.countDown();
            int owner=threads.indexOf(leader.get());
            assertThat(tasks.get(owner).get(2,TimeUnit.SECONDS)).isEqualTo(2);
            assertThat(first.get(2,TimeUnit.SECONDS)).isEqualTo(1);
            assertThat(queries.get()).isEqualTo(2);
        } finally { firstRelease.countDown(); secondRelease.countDown(); }
    }

    @Test void completionAfterDeadlineCannotReviveAnUnscheduledFollower() throws Exception {
        var firstEntered=new CountDownLatch(1); var firstRelease=new CountDownLatch(1);
        var secondEntered=new CountDownLatch(1); var secondRelease=new CountDownLatch(1);
        var leader=new AtomicReference<Thread>(); var queries=new AtomicInteger(); var now=new AtomicLong();
        var reads=new CatalogRevisionReads(() -> {
            if(queries.incrementAndGet()==1) { firstEntered.countDown(); await(firstRelease); return 1; }
            leader.set(Thread.currentThread()); secondEntered.countDown(); await(secondRelease); return 2;
        },ignored -> {},8,Duration.ofSeconds(2),now::get);
        var first=new FutureTask<Long>(() -> reads.read(TimeUnit.SECONDS.toNanos(10))); Thread.ofVirtual().start(first);
        var tasks=new ArrayList<FutureTask<Long>>(); var threads=new ArrayList<Thread>();
        try {
            assertThat(firstEntered.await(2,TimeUnit.SECONDS)).isTrue();
            for(int i=0;i<3;i++) {
                var task=new FutureTask<Long>(() -> reads.read(TimeUnit.SECONDS.toNanos(5)));
                tasks.add(task); threads.add(Thread.ofVirtual().start(task));
            }
            waiting(threads); firstRelease.countDown();
            assertThat(secondEntered.await(2,TimeUnit.SECONDS)).isTrue();
            waiting(threads.stream().filter(t -> t!=leader.get()).toList());
            now.set(TimeUnit.SECONDS.toNanos(6)); secondRelease.countDown();
            int waiter=threads.getFirst()==leader.get() ? 1 : 0;
            assertThatThrownBy(() -> tasks.get(waiter).get(2,TimeUnit.SECONDS))
                    .hasCauseInstanceOf(CatalogRevisionReads.Rejected.class)
                    .satisfies(error -> assertThat(((CatalogRevisionReads.Rejected)error.getCause()).failure())
                            .isEqualTo(CatalogRevisionReads.Failure.QUERY_DEADLINE));
            assertThat(tasks.get(threads.indexOf(leader.get())).get(2,TimeUnit.SECONDS)).isEqualTo(2);
            assertThat(first.get(2,TimeUnit.SECONDS)).isEqualTo(1);
        } finally { firstRelease.countDown(); secondRelease.countDown(); }
    }

    private static void waiting(List<Thread> threads) throws InterruptedException {
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
        while(threads.stream().anyMatch(t -> t.getState()!=Thread.State.TIMED_WAITING)) {
            if(System.nanoTime()>until) throw new AssertionError("readers did not enter bounded wait");
            Thread.sleep(1);
        }
    }
    private static void await(CountDownLatch latch) {
        try { if(!latch.await(4,TimeUnit.SECONDS)) throw new AssertionError("fixture barrier timeout"); }
        catch(InterruptedException e) { Thread.currentThread().interrupt(); throw new AssertionError(e); }
    }
}
