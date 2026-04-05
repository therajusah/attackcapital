#!/bin/bash
set -euo pipefail

WHISPER_DIR="$(dirname "$0")/whisper.cpp"
MODEL_NAME="ggml-small.bin"

# Clone and build whisper.cpp with Metal support
if [ ! -d "$WHISPER_DIR" ]; then
  echo "Cloning whisper.cpp..."
  git clone https://github.com/ggerganov/whisper.cpp.git "$WHISPER_DIR"
fi

cd "$WHISPER_DIR"

echo "Building whisper.cpp with Metal support..."
cmake -B build -DWHISPER_METAL=ON
cmake --build build --config Release -j$(sysctl -n hw.ncpu)

# Download model if not present
if [ ! -f "models/$MODEL_NAME" ]; then
  echo "Downloading small model..."
  bash models/download-ggml-model.sh small
fi

echo ""
echo "Setup complete! To start the whisper server, run:"
echo "  cd services/whisper/whisper.cpp"
echo "  ./build/bin/whisper-server -m models/$MODEL_NAME --host 0.0.0.0 --port 8080"
