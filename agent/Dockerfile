FROM rust:1-alpine AS build
RUN apk add --no-cache musl-dev
WORKDIR /src
COPY . .
RUN cargo build --release

FROM alpine:3.20
RUN apk add --no-cache ca-certificates iputils
COPY --from=build /src/target/release/vigil-agent /usr/local/bin/vigil-agent
ENTRYPOINT ["/usr/local/bin/vigil-agent"]
