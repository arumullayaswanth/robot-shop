# github.com/instana/go-sensor v1.79.0 needs Go 1.24 or newer.
FROM golang:1.24

# "go get" below always pulls the newest dependency versions (there is no
# committed go.mod). If a future version needs an even newer Go, let Go
# download that toolchain instead of failing.
ENV GOTOOLCHAIN=auto

WORKDIR /go/src/app

COPY *.go .

RUN go mod init dispatch && go get
RUN go install

CMD dispatch
