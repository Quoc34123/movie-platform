import java.io.BufferedWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import jdk.jfr.consumer.RecordedEvent;
import jdk.jfr.consumer.RecordedThread;
import jdk.jfr.consumer.RecordingFile;

/** Streams JFR through the standard JDK consumer; JSONL avoids expanding a whole recording in memory. */
public final class CatalogJfr {
    private static String quote(String value) {
        if(value==null) return "null";
        return "\""+value.replace("\\","\\\\").replace("\"","\\\"").replace("\n","\\n").replace("\r","\\r").replace("\t","\\t")+"\"";
    }
    public static void main(String[] args) throws Exception {
        try(var recording=new RecordingFile(Path.of(args[0])); BufferedWriter output=Files.newBufferedWriter(Path.of(args[1]))) {
            while(recording.hasMoreEvents()) {
                RecordedEvent event=recording.readEvent();
                RecordedThread thread=event.hasField("sampledThread") ? event.getThread("sampledThread") : event.getThread();
                List<String> stack=new ArrayList<>();
                if(event.getStackTrace()!=null) for(var frame:event.getStackTrace().getFrames())
                    stack.add(quote(frame.getMethod().getType().getName().replace('/','.')+"."+frame.getMethod().getName()+":"+frame.getLineNumber()));
                String detail="";
                for(String field:List.of("monitorClass","timeout","timedOut","port","bytesRead","bytesWritten","amount"))
                    if(event.hasField(field)) detail+=field+"="+event.getValue(field)+";";
                output.write("{\"type\":"+quote(event.getEventType().getName())+",\"start\":"+quote(event.getStartTime().toString())
                        +",\"end\":"+quote(event.getEndTime().toString())+",\"duration_ms\":"+event.getDuration().toNanos()/1e6
                        +",\"thread\":"+quote(thread==null ? null : thread.getJavaName())+",\"virtual\":"+(thread!=null && thread.isVirtual())
                        +",\"stack\":["+String.join(",",stack)+"],\"truncated\":"+(event.getStackTrace()!=null && event.getStackTrace().isTruncated())
                        +",\"detail\":"+quote(detail)+"}\n");
            }
        }
    }
}
