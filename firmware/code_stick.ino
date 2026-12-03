#define TRIG_PIN 5
#define ECHO_PIN 4
#define BUZZER_PIN 17

const int distanceThreshold = 50;
const int buzzerFrequency = 2000;

void setup() {
  Serial.begin(9600);

  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);

  // Konfigurasi PWM buzzer
  ledcAttach(BUZZER_PIN, buzzerFrequency, 8);

  digitalWrite(TRIG_PIN, LOW);
  ledcWriteTone(BUZZER_PIN, 0);
}

void loop() {
  long distance = measureDistance();

  Serial.print("Jarak Halangan: ");

  if (distance == 0) {
    Serial.println("Tidak terdeteksi");

    // Matikan buzzer
    ledcWriteTone(BUZZER_PIN, 0);
  } else {
    Serial.print(distance);
    Serial.println(" cm");

    if (distance <= distanceThreshold) {
      // Bunyikan buzzer
      ledcWriteTone(BUZZER_PIN, buzzerFrequency);
    } else {
      // Matikan buzzer
      ledcWriteTone(BUZZER_PIN, 0);
    }
  }

  delay(100);
}

long measureDistance() {
  // Kirim sinyal trigger
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);

  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  // Baca durasi pantulan
  long duration = pulseIn(ECHO_PIN, HIGH, 30000);

  if (duration == 0) {
    return 0;
  }

  // Hitung jarak dalam cm
  long distance = duration * 0.0343 / 2;

  if (distance < 1 || distance > 400) {
    return 0;
  }

  return distance;
}