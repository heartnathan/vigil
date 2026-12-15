FROM golang:1.23-alpine AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /vigil-prober .

FROM alpine:3.20
RUN apk add --no-cache ca-certificates iputils
COPY --from=build /vigil-prober /usr/local/bin/vigil-prober
ENTRYPOINT ["/usr/local/bin/vigil-prober"]
