import io
import os
import asyncio
import logging
from contextlib import asynccontextmanager

import torch
import torchaudio
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.responses import JSONResponse
from pyannote.audio import Pipeline

logger = logging.getLogger("pyannote-service")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

HUGGINGFACE_TOKEN = os.environ.get("HUGGINGFACE_TOKEN", "")
PIPELINE_NAME = "pyannote/speaker-diarization-3.1"

pipeline = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global pipeline
    if not HUGGINGFACE_TOKEN:
        logger.error("HUGGINGFACE_TOKEN env var is required")
        raise RuntimeError("HUGGINGFACE_TOKEN env var is required")

    logger.info("Loading pyannote diarization pipeline...")
    pipeline = Pipeline.from_pretrained(PIPELINE_NAME, use_auth_token=HUGGINGFACE_TOKEN)

    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    pipeline.to(device)
    logger.info("Pipeline loaded on device: %s", device)

    yield

    pipeline = None
    logger.info("Pyannote service shut down")


app = FastAPI(title="Pyannote Diarization Service", lifespan=lifespan)


@app.post("/diarize")
async def diarize(file: UploadFile = File(...), num_speakers: int | None = None):
    if pipeline is None:
        raise HTTPException(status_code=503, detail="Pipeline not loaded yet")

    audio_bytes = await file.read()
    if len(audio_bytes) == 0:
        raise HTTPException(status_code=400, detail="Empty audio file")

    try:
        waveform, sample_rate = torchaudio.load(io.BytesIO(audio_bytes))
        audio_input = {"waveform": waveform, "sample_rate": sample_rate}

        params = {}
        if num_speakers is not None:
            params["num_speakers"] = num_speakers

        loop = asyncio.get_event_loop()
        diarization = await loop.run_in_executor(
            None, lambda: pipeline(audio_input, **params)
        )

        speaker_segments = []
        for turn, _, speaker in diarization.itertracks(yield_label=True):
            speaker_segments.append({
                "speaker": speaker,
                "start_ms": int(turn.start * 1000),
                "end_ms": int(turn.end * 1000),
            })

        unique_speakers = sorted(set(seg["speaker"] for seg in speaker_segments))
        speaker_map = {spk: f"Speaker {i + 1}" for i, spk in enumerate(unique_speakers)}

        for seg in speaker_segments:
            seg["speaker"] = speaker_map[seg["speaker"]]

        return JSONResponse(content={
            "segments": speaker_segments,
            "speaker_count": len(unique_speakers),
        })

    except Exception as err:
        logger.error("Diarization failed: %s", err, exc_info=True)
        raise HTTPException(status_code=500, detail="Diarization processing failed") from err


@app.get("/health")
async def health():
    return {"status": "ok", "pipeline_loaded": pipeline is not None}
