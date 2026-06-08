import os
import time
from fastapi import FastAPI, UploadFile, File
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from backend.stt_service import stt_engine, process_stt_result

app = FastAPI(title="AI 무인민원발급기 PoC Backend")

class SpeechTextRequest(BaseModel):
    text: str


# CORS 허용 (로컬 개발용)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 서버 시작 시 STT 모델 로드
@app.on_event("startup")
async def startup_event():
    if not stt_engine.is_loaded:
        stt_engine.load_model()

# 절대 경로 기반으로 frontend 폴더 찾기
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")

# 정적 파일 서빙 (루트 접속 시 index.html 렌더링)
app.mount("/kiosk", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")

@app.get("/")
def read_root():
    return {"message": "AI 무인민원발급기 Backend. UI는 /kiosk 경로로 접속하세요."}

@app.post("/api/stt")
async def process_audio(audio: UploadFile = File(...)):
    """
    프론트엔드에서 녹음된 오디오(wav)를 받아 STT 모듈로 전달하고 결과를 반환합니다.
    """
    temp_audio_path = f"temp_audio_{int(time.time())}.wav"
    try:
        with open(temp_audio_path, "wb") as f:
            f.write(await audio.read())
            
        # 1. 오디오 파일 STT 추론
        raw_text = stt_engine.transcribe(temp_audio_path, filename=audio.filename)
        if not raw_text:
            raise ValueError("STT 엔진에서 텍스트를 인식하지 못했습니다.")
            
        # 2. 후처리 (자모 보정, 동의어 변환, 엔티티 추출)
        result_data = process_stt_result(raw_text)
        
        return JSONResponse(content={
            "status": "success",
            "raw_text": result_data["raw_text"],
            "corrected_text": result_data["corrected_text"],
            "entities": result_data["entities"]
        })
        
    except Exception as e:
        return JSONResponse(content={"status": "error", "message": str(e)}, status_code=500)
    finally:
        if os.path.exists(temp_audio_path):
            os.remove(temp_audio_path)

@app.post("/api/stt/text")
async def process_text(request: SpeechTextRequest):
    """
    프론트엔드에서 음성 인식된 텍스트를 받아 STT 보정 모듈로 전달하고 결과를 반환합니다.
    """
    try:
        raw_text = request.text
        if not raw_text:
            raise ValueError("텍스트 내용이 없습니다.")
            
        # 후처리 (자모 보정, 동의어 변환, 엔티티 추출)
        result_data = process_stt_result(raw_text)
        
        return JSONResponse(content={
            "status": "success",
            "raw_text": result_data["raw_text"],
            "corrected_text": result_data["corrected_text"],
            "entities": result_data["entities"]
        })
    except Exception as e:
        return JSONResponse(content={"status": "error", "message": str(e)}, status_code=500)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host="0.0.0.0", port=8000, reload=True)
