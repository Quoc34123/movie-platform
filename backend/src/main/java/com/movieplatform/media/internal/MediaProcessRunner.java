package com.movieplatform.media.internal;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.TimeUnit;

@Component
@Profile("worker")
class MediaProcessRunner {
    static final long WORKSPACE_LIMIT=11L*1024*1024*1024;
    String run(List<String> command,Path workspace,Instant deadline) {
        Process process=null;
        Path log=workspace.resolve("process.log");
        Path errorLog=workspace.resolve("process.stderr.log");
        try {
            ProcessingFailure.checkDeadline(deadline);
            process=new ProcessBuilder(command).directory(workspace.toFile()).redirectError(errorLog.toFile())
                    .redirectOutput(log.toFile()).start();
            process.getOutputStream().close();
            long nextQuotaCheck=System.nanoTime()+TimeUnit.SECONDS.toNanos(1);
            while(!process.waitFor(200,TimeUnit.MILLISECONDS)) {
                ProcessingFailure.checkDeadline(deadline);
                if(System.nanoTime()>=nextQuotaCheck) {
                    checkWorkspace(workspace);
                    nextQuotaCheck=System.nanoTime()+TimeUnit.SECONDS.toNanos(1);
                }
                if(Files.size(log)>65536 || Files.size(errorLog)>65536) throw new ProcessingFailure(false);
            }
            ProcessingFailure.checkDeadline(deadline);
            checkWorkspace(workspace);
            if(Files.size(log)>65536 || Files.size(errorLog)>65536) throw new ProcessingFailure(false);
            if(process.exitValue()!=0) {
                String error=Files.readString(errorLog).toLowerCase(java.util.Locale.ROOT);
                boolean operational=List.of("cannot allocate memory","no space left on device","resource temporarily unavailable",
                        "input/output error","permission denied","no such file or directory").stream().anyMatch(error::contains);
                throw new ProcessExitFailure(process.exitValue()==1 && !operational);
            }
            return Files.readString(log);
        } catch(InterruptedException interrupted) {
            Thread.currentThread().interrupt(); throw new ProcessingFailure(true);
        } catch(IOException unavailable) { throw new ProcessingFailure(true); }
        finally {
            if(process!=null && process.isAlive()) {
                process.descendants().forEach(child->child.destroyForcibly());
                process.destroyForcibly();
                try { process.waitFor(5,TimeUnit.SECONDS); }
                catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); }
            }
        }
    }
    static void checkWorkspace(Path workspace) throws IOException {
        try(var paths=Files.walk(workspace)) {
            long bytes=0; int files=0;
            var iterator=paths.filter(Files::isRegularFile).iterator();
            while(iterator.hasNext()) {
                Path path=iterator.next();
                bytes+=Files.size(path);
                if(++files>4100 || bytes>WORKSPACE_LIMIT) throw new ProcessingFailure(false);
            }
        }
    }
}
