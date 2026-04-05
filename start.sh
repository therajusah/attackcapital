#!/bin/bash
set -e

echo "============================================"
echo "  Live Transcription App - Setup & Start"
echo "============================================"
echo ""

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

check_command() {
  if ! command -v "$1" &> /dev/null; then
    echo -e "${RED}Missing: $1${NC}"
    echo "$2"
    exit 1
  fi
}

# Check prerequisites
echo "Checking prerequisites..."
check_command "node" "Install Node.js: https://nodejs.org"
check_command "bun" "Install Bun: curl -fsSL https://bun.sh/install | bash"
check_command "docker" "Install Docker: https://docs.docker.com/get-docker/"
check_command "cmake" "Install CMake: brew install cmake (macOS) or apt install cmake (Linux)"
echo -e "${GREEN}All prerequisites found.${NC}"
echo ""

# Step 1: Install npm dependencies
echo "Step 1/6: Installing dependencies..."
npm install --silent 2>/dev/null
echo -e "${GREEN}Dependencies installed.${NC}"

# Step 2: Start PostgreSQL
echo "Step 2/6: Starting PostgreSQL..."
cd packages/db
docker compose up -d 2>/dev/null
cd ../..
echo -e "${GREEN}PostgreSQL running on :5432${NC}"

# Step 3: Create .env files if missing
echo "Step 3/6: Setting up environment..."
if [ ! -f apps/server/.env ]; then
  cat > apps/server/.env << 'EOF'
DATABASE_URL=postgresql://postgres:password@localhost:5432/my-better-t-app
CORS_ORIGIN=http://localhost:3001
WHISPER_SERVER_URL=http://localhost:8080
PYANNOTE_SERVER_URL=http://localhost:8081
EOF
  echo "  Created apps/server/.env"
fi

if [ ! -f apps/web/.env ]; then
  cat > apps/web/.env << 'EOF'
NEXT_PUBLIC_SERVER_URL=http://localhost:3000
EOF
  echo "  Created apps/web/.env"
fi
echo -e "${GREEN}Environment configured.${NC}"

# Step 4: Push database schema
echo "Step 4/6: Pushing database schema..."
# Wait for PostgreSQL to be ready
for i in {1..10}; do
  if docker exec my-better-t-app-postgres pg_isready -U postgres &>/dev/null; then
    break
  fi
  sleep 1
done
npm run db:push --silent 2>/dev/null
echo -e "${GREEN}Database schema ready.${NC}"

# Step 5: Build whisper.cpp
WHISPER_SERVER="services/whisper/whisper.cpp/build/bin/whisper-server"
WHISPER_MODEL="services/whisper/whisper.cpp/models/ggml-small.bin"

if [ ! -f "$WHISPER_SERVER" ] || [ ! -f "$WHISPER_MODEL" ]; then
  echo "Step 5/6: Building whisper.cpp + downloading model (first run only, ~5 min)..."
  bash services/whisper/setup.sh
else
  echo "Step 5/6: whisper.cpp already built."
fi
echo -e "${GREEN}whisper.cpp ready.${NC}"

# Step 6: Start all services
echo "Step 6/6: Starting all services..."
echo ""

# Kill any existing processes on our ports
lsof -ti:8080 2>/dev/null | xargs kill -9 2>/dev/null || true
lsof -ti:3000 2>/dev/null | xargs kill -9 2>/dev/null || true
lsof -ti:3001 2>/dev/null | xargs kill -9 2>/dev/null || true
sleep 1

# Start whisper server in background
cd services/whisper/whisper.cpp
./build/bin/whisper-server -m models/ggml-small.bin --host 0.0.0.0 --port 8080 > /tmp/whisper-server.log 2>&1 &
WHISPER_PID=$!
cd ../../..

# Wait for whisper to load the model
echo "  Waiting for whisper.cpp to load model..."
for i in {1..30}; do
  if curl -s http://localhost:8080/ > /dev/null 2>&1; then
    break
  fi
  sleep 2
done

echo ""
echo -e "${GREEN}============================================${NC}"
echo -e "${GREEN}  All services starting!${NC}"
echo -e "${GREEN}============================================${NC}"
echo ""
echo -e "  Web app:        ${GREEN}http://localhost:3001${NC}"
echo -e "  API server:     ${GREEN}http://localhost:3000${NC}"
echo -e "  Whisper server:  http://localhost:8080 (PID: $WHISPER_PID)"
echo ""
echo -e "${YELLOW}  Speaker diarization is OFF (needs pyannote setup).${NC}"
echo -e "${YELLOW}  Transcription works fine without it.${NC}"
echo ""
echo "  Press Ctrl+C to stop all services."
echo ""

# Cleanup function
cleanup() {
  echo ""
  echo "Stopping services..."
  kill $WHISPER_PID 2>/dev/null || true
  echo "Done."
  exit 0
}
trap cleanup SIGINT SIGTERM

# Start the app (foreground - this keeps the script alive)
npm run dev
