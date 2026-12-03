#
# Build
#
# Maven + Java 8 image. Replaces debian:10, whose apt repositories are archived,
# so "apt-get install maven" no longer works.
FROM maven:3.8-eclipse-temurin-8 AS build

WORKDIR /opt/shipping

COPY pom.xml /opt/shipping/
RUN mvn dependency:resolve
COPY src /opt/shipping/src/
RUN mvn package

#
# Run
#
# openjdk images were removed from Docker Hub. Eclipse Temurin is the maintained replacement.
FROM eclipse-temurin:8-jre

EXPOSE 8080

WORKDIR /opt/shipping

ENV CART_ENDPOINT=cart:8080
ENV DB_HOST=mysql

COPY --from=build /opt/shipping/target/shipping-1.0.jar shipping.jar

CMD [ "java", "-Xmn256m", "-Xmx768m", "-jar", "shipping.jar" ]

