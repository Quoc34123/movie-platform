FROM maven:3.9.11-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml ./
RUN --mount=type=cache,target=/root/.m2 mvn -B dependency:go-offline
COPY src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -B -DskipTests package

FROM eclipse-temurin:21-jre-alpine AS runtime
RUN apk upgrade --no-cache && addgroup -S movie && adduser -S -G movie movie
WORKDIR /app
COPY --from=build --chown=movie:movie /build/target/backend-0.0.1-SNAPSHOT.jar app.jar
USER movie
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]

FROM eclipse-temurin:21-jdk-alpine AS media-test
RUN apk upgrade --no-cache && apk add --no-cache ffmpeg && addgroup -S movie && adduser -S -G movie movie
COPY --from=build /usr/share/maven /usr/share/maven
COPY --from=build /build /build
RUN --mount=type=cache,target=/opt/m2,id=/root/.m2 chown -R movie:movie /build /opt/m2
WORKDIR /build
USER movie
ENV MOVIE_FFMPEG_TESTS=true
ENV JAVA_TOOL_OPTIONS=-Xmx256m
RUN --mount=type=cache,target=/opt/m2,id=/root/.m2 /usr/share/maven/bin/mvn -B -q -Dmaven.repo.local=/opt/m2 -DargLine=-Xmx384m -Dtest=FfmpegTranscoderTests test && cat target/surefire-reports/com.movieplatform.media.internal.FfmpegTranscoderTests.txt

FROM runtime AS worker
USER root
RUN apk add --no-cache ffmpeg && mkdir /media-work && chown movie:movie /media-work
USER movie

FROM runtime AS api
