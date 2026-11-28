#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

const int ldrPin = 8;
const int ledPin = 13;
const byte SECRET_KEY = 0x5A; // Matches SECRET_KEY in app.js

void setup() {
  pinMode(ldrPin, INPUT);
  pinMode(ledPin, OUTPUT);
  digitalWrite(ledPin, LOW);

  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Li-Fi Ready");
  lcd.setCursor(0, 1);
  lcd.print("Waiting...");
}

// Measures how long (in ms) the flashlight stays ON
unsigned long getPulseMs(unsigned long timeoutMs) {
  unsigned long waitStart = millis();
  while (digitalRead(ldrPin) != LOW) {
    if (millis() - waitStart > timeoutMs) return 0;
  }

  unsigned long pulseStart = millis();
  while (digitalRead(ldrPin) == LOW) {
    if (millis() - pulseStart > 1500) break;
  }

  return millis() - pulseStart;
}

void loop() {
  unsigned long startBit = getPulseMs(2000);

  // Matches 700ms Start Bit from app.js (accepts 500ms to 1100ms)
  if (startBit >= 500 && startBit <= 1100) {
    lcd.clear();
    lcd.setCursor(0, 0);
    lcd.print("Receiving...");

    String message = "";

    while (true) {
      byte currentByte = 0;
      bool done = false;

      for (int bitPos = 7; bitPos >= 0; bitPos--) {
        // 950ms timeout safely covers 220ms dark gap + ~470ms '1' pulse
        unsigned long bitMs = getPulseMs(950);
        if (bitMs == 0) {
          done = true;
          break;
        }

        // 285ms cutoff cleanly separates ~240ms ('0') from ~470ms ('1') so 'N' decodes accurately
        if (bitMs > 285) {
          bitSet(currentByte, bitPos);
        }
      }

      if (done) break;
      message += (char)(currentByte ^ SECRET_KEY);
    }

    displayResult(message);
  }
}

void displayResult(String msg) {
  lcd.clear();
  lcd.setCursor(0, 0);

  if (msg.length() == 0) {
    lcd.print("No Data");
    return;
  }

  // 1. Optical Calculator Mode (e.g., "25*8=", "100/4=", "45+55=")
  if (msg.endsWith("=")) {
    String expr = msg.substring(0, msg.length() - 1);
    expr.replace(" ", "");

    for (unsigned int i = 1; i < expr.length(); i++) {
      char op = expr.charAt(i);
      if (op == '+' || op == '-' || op == '*' || op == '/') {
        float a = expr.substring(0, i).toFloat();
        float b = expr.substring(i + 1).toFloat();

        lcd.print(expr);
        lcd.setCursor(0, 1);

        if (op == '/' && b == 0) {
          lcd.print("Err: Div by 0");
          return;
        }

        float ans = (op == '+') ? a + b : (op == '-') ? a - b : (op == '*') ? a * b : a / b;
        lcd.print("= ");
        if (ans == (long)ans) {
          lcd.print((long)ans);
        } else {
          lcd.print(ans, 2);
        }
        return;
      }
    }
  }

  // 2. Smart Lock & IoT Control Commands
  if (msg == "OPEN") {
    lcd.print("ACCESS GRANTED");
    lcd.setCursor(0, 1);
    lcd.print("DOOR UNLOCKED");
    digitalWrite(ledPin, HIGH);
    return;
  }
  if (msg == "LED ON") {
    lcd.print("LIGHT ON");
    digitalWrite(ledPin, HIGH);
    return;
  }
  if (msg == "LED OFF") {
    lcd.print("LIGHT OFF");
    digitalWrite(ledPin, LOW);
    return;
  }

  // 3. Normal Text & Symbols (wraps automatically to Line 2 after 16 chars)
  lcd.print(msg.substring(0, 16));
  if (msg.length() > 16) {
    lcd.setCursor(0, 1);
    lcd.print(msg.substring(16, 32));
  }
}
