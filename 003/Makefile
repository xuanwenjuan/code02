CLANG ?= clang
CFLAGS := -O2 -g -Wall $(CFLAGS)

BPF_DIR := bpf
INTERNAL_DIR := internal
CMD_DIR := cmd
OUTPUT_DIR := output

.PHONY: all bpf generate build clean run test

all: build

bpf:
	$(CLANG) $(CFLAGS) -target bpf -D__TARGET_ARCH_x86_64 \
		-c $(BPF_DIR)/grpc_trace.bpf.c \
		-o $(BPF_DIR)/grpc_trace.bpf.o

generate:
	go generate ./internal/ebpf/...

build: bpf generate
	go mod tidy
	go build -o $(OUTPUT_DIR)/grpc-tracer $(CMD_DIR)/main.go

run: build
	sudo ./$(OUTPUT_DIR)/grpc-tracer -iface eth0

test:
	go test ./... -v

clean:
	rm -rf $(OUTPUT_DIR)
	rm -f $(BPF_DIR)/*.o
	rm -f $(INTERNAL_DIR)/ebpf/*_bpfel.go
	rm -f $(INTERNAL_DIR)/ebpf/*_bpfeb.go
