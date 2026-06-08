import speech_recognition as sr
import sys

def main():
    r = sr.Recognizer()
    
    print("====================================================")
    print("      Python Microphone STT Test Tool")
    print("====================================================")
    
    # 마이크 목록 출력
    try:
        mic_names = sr.Microphone.list_microphone_names()
        print("사용 가능한 마이크 장치 목록:")
        for idx, name in enumerate(mic_names):
            try:
                # 인코딩 에러 방지용으로 콘솔 출력 안전 처리
                print(f"[{idx}] {name.encode(sys.stdout.encoding, errors='replace').decode(sys.stdout.encoding)}")
            except Exception:
                print(f"[{idx}] {name}")
    except Exception as e:
        print(f"마이크 목록 조회 실패: {e}")
        
    print("====================================================")
    print("\n[알림] 기본 마이크 장치를 설정하여 음성 인식을 테스트합니다.")
    
    try:
        mic = sr.Microphone()
    except Exception as e:
        print(f"기본 마이크 초기화 실패: {e}")
        print("마이크 장치가 연결되어 있고 권한이 있는지 확인하세요.")
        return

    try:
        with mic as source:
            print("\n주변 소음을 측정하여 인식 감도를 조절합니다. 1초간 잠시 조용히 해주세요...")
            r.adjust_for_ambient_noise(source, duration=1.0)
            print("감도 조절 완료! 이제 마이크에 말씀하시면 화면에 텍스트가 표시됩니다.")
            print("(종료하려면 Ctrl+C를 누르세요)")
            
            while True:
                try:
                    print("\n[대기 중] 말씀해 보세요...")
                    audio = r.listen(source, timeout=None, phrase_time_limit=8)
                    print("[분석 중] 음성을 텍스트로 인식하고 있습니다...")
                    
                    # Google Web Speech API (한국어 설정)
                    text = r.recognize_google(audio, language="ko-KR")
                    print(f"[성공] 인식 결과: {text}")
                    
                except sr.UnknownValueError:
                    print("-> [인식 불가] 소리는 감지되었으나 단어를 인식할 수 없습니다. (마이크 감도 확인 필요)")
                except sr.RequestError as e:
                    print(f"-> [네트워크 오류] Google API 통신 에러: {e}")
                except Exception as e:
                    print(f"-> [오류 발생]: {e}")
                    
    except KeyboardInterrupt:
        print("\n사용자에 의해 테스트가 종료되었습니다.")
    except Exception as e:
        print(f"\n실행 중 심각한 오류 발생: {e}")

if __name__ == "__main__":
    main()
