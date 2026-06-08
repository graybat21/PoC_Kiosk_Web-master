import re
import math
from jamo import h2j, j2hcj
import Levenshtein
from fuzzywuzzy import process

# ---------------------------------------------------------
# 1. 시나리오 SC-02: 자모 분리 기반 오발음 보정 로직
# ---------------------------------------------------------
def jamo_distance(word1, word2):
    """두 단어를 자모로 분리하여 Levenshtein 거리를 계산하고 유사도(%) 반환"""
    jamo1 = j2hcj(h2j(word1))
    jamo2 = j2hcj(h2j(word2))
    
    max_len = max(len(jamo1), len(jamo2))
    if max_len == 0:
        return 100.0
        
    dist = Levenshtein.distance(jamo1, jamo2)
    similarity = ((max_len - dist) / max_len) * 100
    return similarity

def correct_text_jamo(text, target_words=["주민등록등본", "주민등록초본", "가족관계증명서", "등본", "초본"], threshold=70.0):
    """문장 내 단어 중 타겟 단어와 자모 유사도가 높은 단어를 교정"""
    words = text.split()
    corrected_words = []
    
    for word in words:
        best_match = word
        highest_sim = 0
        
        for target in target_words:
            sim = jamo_distance(word, target)
            if sim > highest_sim:
                highest_sim = sim
                if sim >= threshold:
                    best_match = target
                    
        corrected_words.append(best_match)
        
    return " ".join(corrected_words)

# ---------------------------------------------------------
# 2. 시나리오 SC-03: 동의어/과거 용어 매핑 (Fuzzy)
# ---------------------------------------------------------
SYNONYM_MAP = {
    "호적등본": "가족관계증명서",
    "호적": "가족관계증명서",
    "가족증명서": "가족관계증명서",
    "가족관계증명": "가족관계증명서",
    "주민등본": "주민등록등본",
    "주민초본": "주민등록초본",
    "등본이": "등본",
    "초본이": "초본",
    "등봉": "등본",
    "초봉": "초본",
    "등뽄": "등본",
    "초뽄": "초본",
    "접은": "초본"
}

def map_synonyms(text):
    """동의어 및 구어체/사투리 표현 매핑"""
    # 0. 띄어쓰기가 있는 구어체 사전 매핑 (자모 및 동의어 매핑 정확도 향상)
    text = text.replace("주민 등록", "주민등록")
    text = text.replace("주민등록 등본", "주민등록등본")
    text = text.replace("주민등록 초본", "주민등록초본")
    text = text.replace("호적 등본", "호적등본")
    text = text.replace("주민 등본", "주민등본")
    text = text.replace("주민 초본", "주민초본")

    # 1. 일반 동의어 사전 매핑
    for old_term, new_term in SYNONYM_MAP.items():
        if old_term in text:
            # 가족관계증명서 중복 꼬리말(서서) 방지
            if old_term == "가족관계증명":
                text = re.sub(r'가족관계증명(?!서)', '가족관계증명서', text)
            else:
                text = text.replace(old_term, new_term)
            
    # 2. 앞단에 '주민등록'이 안 붙어 있는 '등본' 및 '초본'을 주민등록등본/주민등록초본으로 확장
    text = re.sub(r'(?<!주민등록\s)(?<!주민등록)등본', '주민등록등본', text)
    text = re.sub(r'(?<!주민등록\s)(?<!주민등록)초본', '주민등록초본', text)
    
    # 3. 최종 공백 제거 및 보정 (매핑 이후 생성된 주민등록 초본 등 최종 보정)
    text = text.replace("주민등록 등본", "주민등록등본")
    text = text.replace("주민등록 초본", "주민등록초본")
    
    return text

# ---------------------------------------------------------
# 3. 시나리오 SC-05, SC-06: 엔티티(수량, 옵션) 추출 로직
# ---------------------------------------------------------
def extract_entities(text):
    """발급 부수 및 옵션 포함 여부를 추출 (사투리/구어 대응)"""
    entities = {}
    
    amount_map = {
        "한": 1, "두": 2, "세": 3, "네": 4, "다섯": 5,
        "하나": 1, "둘": 2, "셋": 3, "넷": 4,
        "일": 1, "이": 2, "삼": 3, "사": 4, "오": 5
    }
    
    # 1. 단위 결합형 추출 (한 장, 두 부, 3통 등)
    amount_pattern = r"(한|두|세|네|다섯|[1-9]+)\s*(통|장|부|개)"
    match = re.search(amount_pattern, text)
    if match:
        num_str = match.group(1)
        if num_str in amount_map:
            entities['copy_count'] = amount_map[num_str]
        elif num_str.isdigit():
            entities['copy_count'] = int(num_str)
    else:
        # 2. 단독 형태 추출 (하나, 둘, 셋, 넷, 다섯 등)
        standalone_pattern = r"\b(하나|둘|셋|넷|다섯)\b"
        match_standalone = re.search(standalone_pattern, text)
        if match_standalone:
            num_str = match_standalone.group(1)
            entities['copy_count'] = amount_map[num_str]
            
    # 뒷자리 포함 여부 (부정어/긍정어 키워드 검색) - 사투리 및 구어 반영
    exclude_keywords = ["가려", "가리", "빼", "미포함", "안 나오게", "숨겨", "별표", "가림", "비공개", "안 보게"]
    include_keywords = ["다 나오게", "포함", "전부", "다 보여", "보여줘", "공개", "다 나오구", "다 오픈"]
    
    # 1) '없이' 부정의 부정이 붙어 '포함'을 표현한 케이스 선처리 (예: 가림 없이, 가림처리 없이)
    if "없이" in text and any(kw in text for kw in ["가림", "가려", "가리"]):
        entities['ssn_option'] = "include"
    # 2) 일반 긍정 키워드 매칭
    elif any(kw in text for kw in include_keywords):
        entities['ssn_option'] = "include"
    # 3) 일반 부정 키워드 매칭
    elif any(kw in text for kw in exclude_keywords):
        entities['ssn_option'] = "exclude"
        
    return entities

# ---------------------------------------------------------
# 4. 통합 파이프라인
# ---------------------------------------------------------
def process_stt_result(raw_text):
    """STT에서 나온 원시 텍스트를 보정하고 엔티티를 추출하는 통합 함수"""
    # 끝에 마침표(.)나 불필요한 공백이 있으면 제거
    cleaned_text = raw_text.strip().rstrip('.')
    
    # 1. 자모 기반 보정 (주민등록등뽄 -> 주민등록등본)
    corrected = correct_text_jamo(cleaned_text)
    
    # 2. 동의어 매핑 (호적등본 -> 가족관계증명서)
    corrected = map_synonyms(corrected)
    
    # 3. 엔티티 추출 (옵션 선택용)
    entities = extract_entities(corrected)
    
    return {
        "raw_text": raw_text,
        "corrected_text": corrected.strip(),
        "entities": entities
    }

# ---------------------------------------------------------
# 5. Qwen-ASR 모듈 로더 (조건부 실행)
# ---------------------------------------------------------
class STTModelWrapper:
    def __init__(self):
        self.model = None
        self.is_loaded = False
        
    def load_model(self):
        try:
            from qwen_asr import Qwen3ASRModel
            print("[Info] Loading Qwen3-ASR-0.6B model...")
            self.model = Qwen3ASRModel.from_pretrained("Qwen/Qwen3-ASR-0.6B")
            self.is_loaded = True
            print("[Info] Model loaded successfully.")
        except Exception as e:
            print(f"[Warning] Failed to load Qwen ASR model: {e}")
            print("[Warning] Running in MOCK mode.")
            
    def transcribe(self, audio_path, filename=None):
        # 1. Qwen3-ASR 모델이 로드된 경우 사용
        if self.is_loaded:
            try:
                results = self.model.transcribe(audio=audio_path)
                if results:
                    return results[0].text
                return ""
            except Exception as e:
                print(f"[Error] Qwen transcription failed: {e}")
                
        # 3. 모델 미로드 또는 에러 시, Google Web Speech API로 대체 처리 (마이크 입력 대응)
        print("[Info] Qwen model not active or failed. Using Google Speech Recognition fallback...")
        try:
            import speech_recognition as sr
            r = sr.Recognizer()
            with sr.AudioFile(audio_path) as source:
                audio_data = r.record(source)
                text = r.recognize_google(audio_data, language="ko-KR")
                print(f"[Info] Google STT Fallback Result: {text}")
                return text
        except Exception as google_err:
            print(f"[Error] Google STT Fallback failed: {google_err}")
            
        raise RuntimeError("STT 엔진이 로드되지 않았고 Google STT 대체 작동도 실패했습니다.")

# 전역 인스턴스 (서버 시작 시 1회 로드용)
stt_engine = STTModelWrapper()
stt_engine.load_model()  # 실제 Qwen3-ASR 모델 로드
