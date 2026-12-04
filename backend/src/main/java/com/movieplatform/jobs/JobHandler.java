package com.movieplatform.jobs;

/** Implementations belong to the owning business module and are activated only in workers. */
public interface JobHandler {
    String type();
    void handle(JobExecution execution) throws Exception;
}
