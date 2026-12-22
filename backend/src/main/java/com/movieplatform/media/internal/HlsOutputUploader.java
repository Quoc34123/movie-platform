package com.movieplatform.media.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import java.io.IOException;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

/** Each barrier completes before a referencing playlist can become visible. */
@Component
@Profile("worker")
class HlsOutputUploader {
    static final int OUTPUT_FILES=4096;
    static final long OUTPUT_BYTES=10L*1024*1024*1024;
    private final MediaProcessingStorage storage;
    private final int concurrency;

    HlsOutputUploader(MediaProcessingStorage storage,@Value("${movie.media.hls-upload-concurrency:4}") int concurrency) {
        if(concurrency<1 || concurrency>8) throw new IllegalArgumentException("HLS upload concurrency must be between 1 and 8");
        this.storage=storage; this.concurrency=concurrency;
    }

    void upload(String prefix,Path output,Instant deadline) throws IOException {
        List<Path> files;
        try(var paths=Files.walk(output)) {
            files=paths.filter(path->Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS)).sorted().toList();
        }
        Path master=output.resolve("master.m3u8");
        if(files.isEmpty() || files.size()>OUTPUT_FILES || !files.contains(master)) throw new ProcessingFailure(false);
        long bytes=0;
        for(Path file:files) {
            long size=Files.size(file); bytes+=size;
            if(size==0 || bytes>OUTPUT_BYTES) throw new ProcessingFailure(false);
        }
        var executor=Executors.newFixedThreadPool(concurrency);
        var failed=new AtomicReference<RuntimeException>();
        try {
            uploadPhase(files.stream().filter(file->!file.toString().endsWith(".m3u8")).toList(),prefix,output,deadline,executor,failed);
            uploadPhase(files.stream().filter(file->file.toString().endsWith(".m3u8") && !file.equals(master)).toList(),prefix,output,deadline,executor,failed);
            uploadPhase(List.of(master),prefix,output,deadline,executor,failed);
            ProcessingFailure.checkDeadline(deadline);
        } finally {
            // Do not return (and let the worker delete files) while synchronous storage writes still run.
            executor.shutdown();
            boolean interrupted=false;
            while(!executor.isTerminated()) {
                try { executor.awaitTermination(200,TimeUnit.MILLISECONDS); }
                catch(InterruptedException ignored) { interrupted=true; }
            }
            if(interrupted) Thread.currentThread().interrupt();
        }
    }

    private void uploadPhase(List<Path> files,String prefix,Path output,Instant deadline,ExecutorService executor,
                             AtomicReference<RuntimeException> failed) {
        var completions=new ExecutorCompletionService<Void>(executor);
        int submitted=0,completed=0;
        try {
            while(completed<files.size()) {
                ProcessingFailure.checkDeadline(deadline);
                if(failed.get()!=null) throw failed.get();
                while(submitted<files.size() && submitted-completed<concurrency && failed.get()==null) {
                    Path file=files.get(submitted++);
                    completions.submit(()->{
                        try {
                            ProcessingFailure.checkDeadline(deadline);
                            if(failed.get()!=null) throw failed.get();
                            String relative=output.relativize(file).toString().replace('\\','/');
                            storage.upload(prefix+relative,file,relative.endsWith(".m3u8")?"application/vnd.apple.mpegurl":"video/mp2t");
                            return null;
                        } catch(RuntimeException failure) { failed.compareAndSet(null,failure); throw failure; }
                    });
                }
                Future<Void> completion=completions.poll(200,TimeUnit.MILLISECONDS);
                if(completion!=null) { completion.get(); completed++; }
            }
        } catch(InterruptedException interrupted) {
            Thread.currentThread().interrupt(); failed.compareAndSet(null,new ProcessingFailure(true)); throw failed.get();
        } catch(ExecutionException failure) {
            RuntimeException classified=failure.getCause() instanceof RuntimeException runtime?runtime:new ProcessingFailure(true);
            failed.compareAndSet(null,classified); throw failed.get();
        } catch(RuntimeException failure) { failed.compareAndSet(null,failure); throw failed.get(); }
    }
}
