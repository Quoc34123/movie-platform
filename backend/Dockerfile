FROM maven:3.9.11-eclipse-temurin-21 AS build
WORKDIR /build
COPY pom.xml ./
RUN --mount=type=cache,target=/root/.m2 mvn -B dependency:go-offline
COPY src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -B -DskipTests package

FROM eclipse-temurin:21-jre-alpine
RUN apk upgrade --no-cache && addgroup -S movie && adduser -S -G movie movie
WORKDIR /app
COPY --from=build --chown=movie:movie /build/target/backend-0.0.1-SNAPSHOT.jar app.jar
USER movie
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
