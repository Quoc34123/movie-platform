package com.movieplatform.activity.internal;

import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.TransactionException;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;

@RestController
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class RankingController {
    private final RankingStore rankings;
    private final ApiErrorWriter errors;
    RankingController(RankingStore rankings,ApiErrorWriter errors) { this.rankings=rankings; this.errors=errors; }
    @GetMapping("/api/v1/rankings")
    ResponseEntity<HomeRankings> read() { return ResponseEntity.ok().header("Cache-Control","no-store").body(rankings.read()); }
    @ExceptionHandler({DataAccessException.class,TransactionException.class})
    void unavailable(HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,503); }
}
