import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

/** Finite, no-explicit-retry HTTP/1.1 bursts; writes one row for every attempt. */
public class CatalogLoad {
    record Sample(int index,int status,double latency,double dispatch,String upstream,boolean valid,String error) {}
    public static void main(String[] args) throws Exception {
        if(args.length!=7) throw new IllegalArgumentException("url expected-body count concurrency csv prefix timing-file");
        URI uri=URI.create(args[0]);
        boolean fixture=uri.getHost()!=null && (uri.getHost().equals("127.0.0.1")
                || (uri.getHost().equals("proxy") && uri.getPort()==8080));
        if(!"http".equals(uri.getScheme()) || !fixture || uri.getUserInfo()!=null)
            throw new IllegalArgumentException("Only owned loopback or Docker proxy fixtures are supported");
        int count=Integer.parseInt(args[2]), concurrency=Integer.parseInt(args[3]);
        if(count<1 || count>1000 || concurrency<1 || concurrency>count) throw new IllegalArgumentException("Invalid workload");
        String prefix=args[5];
        if(!prefix.matches("[A-Za-z0-9-]{1,40}")) throw new IllegalArgumentException("Invalid request ID prefix");
        System.setProperty("jdk.httpclient.disableRetryConnect","true");
        byte[] expected=MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(Path.of(args[1])));
        var client=HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(10)).followRedirects(HttpClient.Redirect.NEVER).build();
        // Warm generator classes/connections via health only, outside the measured Catalog window.
        URI health=uri.resolve("/api/v1/health");
        for(int i=0;i<10;i++) client.send(HttpRequest.newBuilder(health).timeout(Duration.ofSeconds(10)).GET().build(),HttpResponse.BodyHandlers.discarding());
        var ready=new CountDownLatch(concurrency);
        var gate=new CountDownLatch(1);
        var permits=new Semaphore(concurrency);
        Sample[] samples=new Sample[count];
        long[] epoch=new long[1];
        long elapsed;
        try(var executor=Executors.newVirtualThreadPerTaskExecutor()) {
            var pending=new ArrayList<Future<?>>();
            for(int i=0;i<count;i++) {
                final int index=i;
                pending.add(executor.submit(() -> {
                    boolean acquired=false;
                    try {
                        permits.acquire(); acquired=true;
                        ready.countDown(); gate.await();
                        long start=System.nanoTime();
                        int status=0; String upstream="", error=""; boolean valid=false;
                        try {
                            var request=HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(30))
                                    .header("X-Request-ID",prefix+"-"+index).GET().build();
                            var response=client.send(request,HttpResponse.BodyHandlers.ofByteArray());
                            status=response.statusCode();
                            upstream=response.headers().firstValue("X-Bench-Upstream").orElse("");
                            String cache=response.headers().firstValue("Cache-Control").orElse("");
                            boolean id=response.headers().firstValue("X-Request-ID").orElse("").equals(prefix+"-"+index);
                            if(status==200) valid=id && cache.equals("public, max-age=60")
                                    && Arrays.equals(expected,MessageDigest.getInstance("SHA-256").digest(response.body()));
                            else if(status==503) valid=id && cache.equals("no-store")
                                    && new String(response.body(),StandardCharsets.UTF_8).matches("(?s).*\"code\"\\s*:\\s*\"SERVICE_UNAVAILABLE\".*");
                        } catch(Exception failure) {
                            error=failure.getClass().getSimpleName();
                            Throwable cause=failure;
                            for(int depth=0;depth<8 && cause.getCause()!=null && cause.getCause()!=cause;depth++) {
                                cause=cause.getCause(); error+="/"+cause.getClass().getSimpleName();
                            }
                            String detail=String.valueOf(cause.getMessage()).replaceAll("[^A-Za-z0-9 .:()-]","_");
                            error+=" "+detail.substring(0,Math.min(detail.length(),160));
                        }
                        samples[index]=new Sample(index,status,(System.nanoTime()-start)/1e6,(start-epoch[0])/1e6,upstream,valid,error);
                    } catch(InterruptedException failure) { Thread.currentThread().interrupt(); throw new RuntimeException(failure); }
                    finally { if(acquired) permits.release(); }
                }));
            }
            if(!ready.await(30,TimeUnit.SECONDS)) {
                gate.countDown(); executor.shutdownNow();
                throw new IllegalStateException("Generator tasks not ready");
            }
            Files.writeString(Path.of(args[4]+".ready"),"ready",StandardCharsets.UTF_8);
            long barrierDeadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(60);
            while(!Files.exists(Path.of(args[4]+".go"))) {
                if(System.nanoTime()>barrierDeadline) {
                    gate.countDown(); executor.shutdownNow();
                    throw new IllegalStateException("Coordinator did not release generator");
                }
                Thread.sleep(5);
            }
            epoch[0]=System.nanoTime(); gate.countDown();
            for(var future:pending) future.get(90,TimeUnit.SECONDS);
            elapsed=System.nanoTime()-epoch[0];
        } finally { client.close(); }
        try(var writer=Files.newBufferedWriter(Path.of(args[4]),StandardCharsets.UTF_8)) {
            writer.write("index,status,latency_ms,dispatch_ms,upstream,valid,error\n");
            for(var s:samples) writer.write(String.format(Locale.ROOT,"%d,%d,%.6f,%.6f,%s,%d,%s%n",
                    s.index(),s.status(),s.latency(),s.dispatch(),s.upstream(),s.valid()?1:0,s.error()));
        }
        Files.writeString(Path.of(args[6]),Double.toString(elapsed/1e9),StandardCharsets.UTF_8);
        System.out.println("Recorded "+count+" attempts in "+elapsed/1e9+" seconds");
    }
}
