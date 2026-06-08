// DOM Elements
const currentTimeEl = document.getElementById('currentTime');
const micBtn = document.getElementById('micBtn');
const micContainer = document.getElementById('micContainer');
const statusText = document.getElementById('statusText');
const resultCard = document.getElementById('resultCard');
const rawTextEl = document.getElementById('rawText');
const correctedTextEl = document.getElementById('correctedText');

const mainScreen = document.getElementById('mainScreen');
const optionsScreen = document.getElementById('optionsScreen');

const backdoorTrigger = document.getElementById('backdoorTrigger');
const backdoorPanel = document.getElementById('backdoorPanel');
const backdoorInput = document.getElementById('backdoorInput');
const backdoorSubmit = document.getElementById('backdoorSubmit');
const backdoorClose = document.getElementById('backdoorClose');

const btnMinus = document.getElementById('btnMinus');
const btnPlus = document.getElementById('btnPlus');
const copyCountEl = document.getElementById('copyCount');
const btnCancel = document.getElementById('btnCancel');
const btnConfirm = document.getElementById('btnConfirm');
const btnNextStep = document.getElementById('btnNextStep');

// State
let isRecording = false;
let recognition = null;
let finalSpeechResult = "";
let audioContext = null;
let scriptProcessor = null;
let audioSource = null;
let mediaStream = null;
let leftchannel = [];
let recordingLength = 0;
let sampleRate = 0;
let copyCount = 1;

// 예시 음성 재생 관련 상태 변수
let playingAudio = null;
let currentPlayingCard = null;

// 1. Time Update
setInterval(() => {
    const now = new Date();
    currentTimeEl.textContent = now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}, 1000);

// 2. Microphone & Web Speech API + MediaRecorder 병렬 처리
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

if (SpeechRecognition) {
    try {
        recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = 'ko-KR';

        recognition.onresult = (event) => {
            let interimTranscript = '';
            for (let i = event.resultIndex; i < event.results.length; ++i) {
                if (event.results[i].isFinal) {
                    finalSpeechResult = event.results[i][0].transcript;
                } else {
                    interimTranscript += event.results[i][0].transcript;
                }
            }
            // 사용자가 마이크로 말한 내용 실시간 업데이트
            if (interimTranscript) {
                statusText.textContent = "듣고 있습니다: " + interimTranscript;
            }
        };

        recognition.onerror = (event) => {
            console.error("Speech recognition error", event.error);
        };

        recognition.onend = () => {
            // Web Speech API 종료 (MediaRecorder는 별도로 관리)
            console.log("[WebSpeech] Recognition ended. Interim text:", finalSpeechResult);
        };
    } catch (e) {
        console.error("SpeechRecognition initialization failed:", e);
        recognition = null;
    }
}

micContainer.addEventListener('click', () => {
    if (isRecording) {
        stopRecording();
    } else {
        startRecording();
    }
});

async function startRecording() {
    // 예시 음성 재생 중이면 중지
    if (playingAudio) {
        playingAudio.pause();
        playingAudio.currentTime = 0;
        if (currentPlayingCard) {
            currentPlayingCard.classList.remove('playing');
        }
        playingAudio = null;
        currentPlayingCard = null;
    }
    try {
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        
        // AudioContext를 활용해 16kHz PCM WAV를 직접 생성하기 위한 초기화
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        sampleRate = audioContext.sampleRate;
        
        audioSource = audioContext.createMediaStreamSource(mediaStream);
        scriptProcessor = audioContext.createScriptProcessor(2048, 1, 1);
        
        leftchannel = [];
        recordingLength = 0;
        
        scriptProcessor.onaudioprocess = function(e) {
            if (!isRecording) return;
            const block = e.inputBuffer.getChannelData(0);
            leftchannel.push(new Float32Array(block));
            recordingLength += block.length;
        };
        
        audioSource.connect(scriptProcessor);
        scriptProcessor.connect(audioContext.destination);
        
        isRecording = true;
        micContainer.classList.add('recording');
        statusText.textContent = "듣고 있습니다...";
        resultCard.classList.add('hidden');
        btnNextStep.style.display = 'none';
        finalSpeechResult = "";

        // Web Speech API로 실시간 텍스트 표시 시작 (병렬)
        if (recognition) {
            try { recognition.start(); } catch (e) { /* 무시 */ }
        }

    } catch (err) {
        console.error("Microphone access denied", err);
        statusText.textContent = "마이크 권한이 필요합니다.";
    }
}

function stopRecording() {
    isRecording = false;
    micContainer.classList.remove('recording');
    
    // Web Speech API 중지
    if (recognition) {
        try { recognition.stop(); } catch (e) { /* 무시 */ }
    }
    
    // 오디오 처리 노드 정리
    if (scriptProcessor) {
        scriptProcessor.disconnect();
        scriptProcessor.onaudioprocess = null;
    }
    if (audioSource) {
        audioSource.disconnect();
    }
    if (audioContext && audioContext.state !== 'closed') {
        audioContext.close();
    }
    if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
    }
    
    // 녹음된 PCM 데이터를 표준 16-bit, 16kHz WAV 파일로 인코딩
    if (recordingLength > 0) {
        const audioBlob = encodeWAV();
        statusText.textContent = "AI 모델로 분석 중...";
        sendAudioToBackend(audioBlob);
    } else {
        statusText.textContent = "녹음된 음성이 없습니다.";
    }
}

// WAV 인코딩 및 다운샘플링 헬퍼 함수군
function encodeWAV() {
    const flatBuffer = new Float32Array(recordingLength);
    let offset = 0;
    for (let i = 0; i < leftchannel.length; i++) {
        flatBuffer.set(leftchannel[i], offset);
        offset += leftchannel[i].length;
    }

    const targetSampleRate = 16000;
    const downsampledBuffer = downsample(flatBuffer, sampleRate, targetSampleRate);
    const buffer = new ArrayBuffer(44 + downsampledBuffer.length * 2);
    const view = new DataView(buffer);

    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + downsampledBuffer.length * 2, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetSampleRate, true);
    view.setUint32(28, targetSampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(view, 36, 'data');
    view.setUint32(40, downsampledBuffer.length * 2, true);

    let index = 44;
    for (let i = 0; i < downsampledBuffer.length; i++) {
        const s = Math.max(-1, Math.min(1, downsampledBuffer[i]));
        view.setInt16(index, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        index += 2;
    }

    return new Blob([view], { type: 'audio/wav' });
}

function downsample(buffer, fromRate, toRate) {
    if (fromRate === toRate) return buffer;
    const sampleRatio = fromRate / toRate;
    const newLength = Math.round(buffer.length / sampleRatio);
    const result = new Float32Array(newLength);
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < result.length) {
        const nextOffsetBuffer = Math.round((offsetResult + 1) * sampleRatio);
        let accum = 0, count = 0;
        for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
            accum += buffer[i];
            count++;
        }
        result[offsetResult] = count > 0 ? accum / count : 0;
        offsetResult++;
        offsetBuffer = nextOffsetBuffer;
    }
    return result;
}

function writeString(view, offset, string) {
    for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
    }
}

// 3. Backend Communication - 오디오 파일을 Qwen3-ASR 모델로 전송
async function sendAudioToBackend(blob, customFilename = "recording.wav") {
    const formData = new FormData();
    formData.append("audio", blob, customFilename);

    try {
        const response = await fetch("/api/stt", {
            method: "POST",
            body: formData
        });

        let data;
        try {
            data = await response.json();
        } catch (e) {
            throw new Error("서버 응답을 해석할 수 없습니다.");
        }

        if (!response.ok || data.status === "error") {
            throw new Error(data.message || "서버 내부 오류가 발생했습니다.");
        }
        
        showSttResult(data.raw_text, data.corrected_text, data.entities);
    } catch (error) {
        console.error("통신 에러:", error);
        statusText.textContent = "오류: " + error.message;
        resultCard.classList.add('hidden');
    }
}

// 백도어 시뮬레이터용 텍스트 전송 함수 (유지)
async function sendTextToBackend(text) {
    try {
        const response = await fetch("/api/stt/text", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ text: text })
        });

        if (!response.ok) throw new Error("서버 응답 오류");

        const data = await response.json();
        
        if (data.status === "success") {
            showSttResult(data.raw_text, data.corrected_text, data.entities);
        } else {
            statusText.textContent = "인식 실패: " + data.message;
            resultCard.classList.add('hidden');
        }
    } catch (error) {
        console.error("통신 에러:", error);
        statusText.textContent = "서버 통신 에러가 발생했습니다.";
        resultCard.classList.add('hidden');
    }
}

function showSttResult(raw, corrected, entities) {
    // 1. 보정 텍스트를 기반으로 3대 서류 종류 판별
    const documentTypes = ["주민등록등본", "주민등록초본", "가족관계증명서"];
    const matched = documentTypes.find(doc => corrected.includes(doc));

    if (matched) {
        statusText.textContent = "인식 완료";
        rawTextEl.textContent = raw;
        correctedTextEl.textContent = corrected;
        resultCard.classList.remove('hidden');

        // 추출된 엔티티가 있으면 옵션 화면에 동적 반영
        if (entities) {
            // 1) 발급 부수 설정
            if (entities.copy_count) {
                copyCount = entities.copy_count;
                copyCountEl.textContent = copyCount;
            } else {
                copyCount = 1;
                copyCountEl.textContent = copyCount;
            }

            // 2) 주민등록번호 뒷자리 표시 여부 설정
            if (entities.ssn_option === "include") {
                document.querySelector('input[name="ssn"][value="include"]').checked = true;
            } else {
                document.querySelector('input[name="ssn"][value="exclude"]').checked = true;
            }
        }

        const optionsTitleEl = optionsScreen.querySelector('h1.greeting');
        if (optionsTitleEl) {
            optionsTitleEl.textContent = `${matched} 발급 상세 옵션`;
        }

        // 인식 완료 후 다음 단계 이동 버튼 노출
        btnNextStep.style.display = 'block';
    } else {
        // 3대 서류가 감지되지 않은 경우 메인 화면을 유지하고 에러 노출
        statusText.textContent = "죄송합니다. 요청하신 서류를 인식하지 못했습니다. 등본, 초본, 또는 가족관계증명서를 다시 말씀해 주세요.";
        rawTextEl.textContent = raw;
        correctedTextEl.textContent = corrected;
        resultCard.classList.remove('hidden');
        btnNextStep.style.display = 'none';
    }
}

// 4. Backdoor Simulator Logic
let clickCount = 0;
let clickTimer = null;

backdoorTrigger.addEventListener('click', () => {
    clickCount++;
    clearTimeout(clickTimer);
    if (clickCount >= 3) {
        backdoorPanel.classList.remove('hidden');
        backdoorInput.focus();
        clickCount = 0;
    } else {
        clickTimer = setTimeout(() => { clickCount = 0; }, 1000);
    }
});

backdoorClose.addEventListener('click', () => {
    backdoorPanel.classList.add('hidden');
});

backdoorSubmit.addEventListener('click', () => {
    const text = backdoorInput.value.trim();
    if (text) {
        backdoorPanel.classList.add('hidden');
        backdoorInput.value = '';
        // 백도어 입력 텍스트도 백엔드 보정 API를 거치도록 수정
        statusText.textContent = "인식 중...";
        sendTextToBackend(text);
    }
});

backdoorInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') backdoorSubmit.click();
});

// 단축키 (Ctrl + Shift + D)
document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        backdoorPanel.classList.remove('hidden');
        backdoorInput.focus();
    }
});

// 5. Options Screen Logic
btnMinus.addEventListener('click', () => {
    if (copyCount > 1) {
        copyCount--;
        copyCountEl.textContent = copyCount;
    }
});

btnPlus.addEventListener('click', () => {
    if (copyCount < 10) {
        copyCount++;
        copyCountEl.textContent = copyCount;
    }
});

btnCancel.addEventListener('click', () => {
    optionsScreen.classList.add('hidden');
    mainScreen.classList.remove('hidden');
    resultCard.classList.add('hidden');
    btnNextStep.style.display = 'none';
    statusText.textContent = "마이크 버튼을 누르고 말씀하세요";
    
    // 예시 음성 재생 중이면 중지
    if (playingAudio) {
        playingAudio.pause();
        playingAudio.currentTime = 0;
        if (currentPlayingCard) {
            currentPlayingCard.classList.remove('playing');
        }
        playingAudio = null;
        currentPlayingCard = null;
    }
});

btnConfirm.addEventListener('click', () => {
    const ssnOption = document.querySelector('input[name="ssn"]:checked').value;
    alert(`발급 진행\n수량: ${copyCount}부\n주민번호: ${ssnOption === 'include' ? '포함' : '미포함'}`);
    btnCancel.click(); // Reset
});

btnNextStep.addEventListener('click', () => {
    mainScreen.classList.add('hidden');
    optionsScreen.classList.remove('hidden');
    btnNextStep.style.display = 'none';
});

// 6. 예시 음성파일 선택 및 재생/전송 로직
const tabBtns = document.querySelectorAll('.tab-btn');
const tabContents = document.querySelectorAll('.tab-content');

// 브라우저에서 MP3 등의 오디오 파일을 16kHz 16-bit Mono WAV로 디코딩 및 인코딩하는 헬퍼 함수
async function convertToWav(arrayBuffer) {
    const tempCtx = new (window.AudioContext || window.webkitAudioContext)();
    const audioBuffer = await tempCtx.decodeAudioData(arrayBuffer);
    
    // 16000Hz로 다운샘플링하여 OfflineAudioContext에서 mono 채널 렌더링
    const targetSampleRate = 16000;
    const offlineCtx = new OfflineAudioContext(
        1, // 1 channel (mono)
        Math.round(audioBuffer.duration * targetSampleRate),
        targetSampleRate
    );
    
    const bufferSource = offlineCtx.createBufferSource();
    bufferSource.buffer = audioBuffer;
    bufferSource.connect(offlineCtx.destination);
    bufferSource.start();
    
    const renderedBuffer = await offlineCtx.startRendering();
    const pcmData = renderedBuffer.getChannelData(0);
    
    // 16-bit WAV 구조 생성
    const buffer = new ArrayBuffer(44 + pcmData.length * 2);
    const view = new DataView(buffer);
    
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + pcmData.length * 2, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetSampleRate, true);
    view.setUint32(28, targetSampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(view, 36, 'data');
    view.setUint32(40, pcmData.length * 2, true);
    
    let index = 44;
    for (let i = 0; i < pcmData.length; i++) {
        const s = Math.max(-1, Math.min(1, pcmData[i]));
        view.setInt16(index, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        index += 2;
    }
    
    tempCtx.close();
    return new Blob([view], { type: 'audio/wav' });
}

tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        
        // 재생 중인 오디오 중지
        if (playingAudio) {
            playingAudio.pause();
            playingAudio.currentTime = 0;
            if (currentPlayingCard) {
                currentPlayingCard.classList.remove('playing');
            }
            playingAudio = null;
            currentPlayingCard = null;
            statusText.textContent = "마이크 버튼을 누르고 말씀하세요";
        }

        // 탭 버튼 및 컨텐츠 활성화 상태 변경
        tabBtns.forEach(b => b.classList.remove('active'));
        tabContents.forEach(c => c.classList.remove('active'));
        
        btn.classList.add('active');
        document.getElementById(`tab-${targetTab}`).classList.add('active');
    });
});

// 재생 버튼 클릭 이벤트
const playBtns = document.querySelectorAll('.play-btn');
playBtns.forEach(btn => {
    btn.addEventListener('click', async (e) => {
        e.stopPropagation(); // 부모 엘리먼트로 이벤트 버블링 방지
        const fileName = btn.getAttribute('data-file');
        if (!fileName) return;

        // 마이크 녹음 중이면 중지
        if (isRecording) {
            stopRecording();
        }

        // 이미 다른 예시 음성이 재생 중이면 중지
        if (playingAudio) {
            playingAudio.pause();
            playingAudio.currentTime = 0;
            if (currentPlayingCard) {
                currentPlayingCard.classList.remove('playing');
            }
            
            // 같은 버튼을 다시 클릭한 것이라면 재생 중지만 하고 리턴
            if (currentPlayingCard === btn) {
                playingAudio = null;
                currentPlayingCard = null;
                statusText.textContent = "마이크 버튼을 누르고 말씀하세요";
                return;
            }
        }

        // 신규 재생 설정
        currentPlayingCard = btn;
        btn.classList.add('playing');
        statusText.textContent = "예시 음성 재생 중...";
        resultCard.classList.add('hidden');

        playingAudio = new Audio(`examples/${fileName}`);

        playingAudio.onerror = (e) => {
            console.error("Audio load error:", e);
            statusText.textContent = "예시 오디오 파일 로드 실패";
            btn.classList.remove('playing');
            playingAudio = null;
            currentPlayingCard = null;
        };

        playingAudio.onended = () => {
            btn.classList.remove('playing');
            statusText.textContent = "마이크 버튼을 누르고 말씀하세요";
            playingAudio = null;
            currentPlayingCard = null;
        };

        playingAudio.play().catch(err => {
            console.error("Audio play failed:", err);
            statusText.textContent = "음성 재생을 시작할 수 없습니다. (브라우저 상호작용 필요)";
            btn.classList.remove('playing');
            playingAudio = null;
            currentPlayingCard = null;
        });
    });
});

// 테스트 버튼 클릭 이벤트
const testBtns = document.querySelectorAll('.test-btn');
testBtns.forEach(btn => {
    btn.addEventListener('click', async (e) => {
        e.stopPropagation(); // 부모 엘리먼트로 이벤트 버블링 방지
        const fileName = btn.getAttribute('data-file');
        if (!fileName) return;

        // 마이크 녹음 중이면 중지
        if (isRecording) {
            stopRecording();
        }

        // 재생 중인 오디오가 있으면 중지
        if (playingAudio) {
            playingAudio.pause();
            playingAudio.currentTime = 0;
            if (currentPlayingCard) {
                currentPlayingCard.classList.remove('playing');
            }
            playingAudio = null;
            currentPlayingCard = null;
        }

        statusText.textContent = "AI 모델로 분석 중...";
        resultCard.classList.add('hidden');

        try {
            // 상대 경로로 오디오 파일 로드
            const response = await fetch(`examples/${fileName}`);
            if (!response.ok) throw new Error("음성 파일을 가져올 수 없습니다.");
            const arrayBuffer = await response.arrayBuffer();
            
            const ext = fileName.split('.').pop().toLowerCase();
            let wavBlob;
            let wavFilename;
            
            if (ext === 'wav') {
                wavBlob = new Blob([arrayBuffer], { type: 'audio/wav' });
                wavFilename = fileName;
            } else {
                wavBlob = await convertToWav(arrayBuffer);
                wavFilename = fileName.replace('.mp3', '.wav');
            }
            
            // 백엔드로 전송
            await sendAudioToBackend(wavBlob, wavFilename);
        } catch (error) {
            console.error("예시 파일 처리 에러:", error);
            statusText.textContent = "오류: " + error.message;
        }
    });
});
