const SECRET_KEY = 0x5A; // Must match Arduino SECRET_KEY
const sendBtn = document.getElementById("sendBtn");
const messageInput = document.getElementById("messageInput");
const statusText = document.getElementById("status");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const hiddenVideo = document.createElement("video");
hiddenVideo.setAttribute("playsinline", "");
hiddenVideo.muted = true;
hiddenVideo.style.display = "none";
document.body.appendChild(hiddenVideo);

async function getRearTorch() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error("Camera API not supported in this browser.");
  }

  const testStream = async (stream) => {
    const tracks = stream.getVideoTracks();
    const track = tracks.length > 0 ? tracks.at(0) : null;
    if (!track) return null;

    hiddenVideo.srcObject = stream;
    await hiddenVideo.play().catch(() => {});
    await sleep(150);

    const caps = track.getCapabilities ? track.getCapabilities() : {};
    if (caps.torch) {
      return { track, stream };
    }

    stream.getTracks().forEach((t) => t.stop());
    return null;
  };

  // 1. Try main rear environment camera
  try {
    const envStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } }
    });
    const res = await testStream(envStream);
    if (res) return res;
  } catch (_) {}

  // 2. Fallback scan across all rear lenses (multi-camera Android phones)
  const devices = await navigator.mediaDevices.enumerateDevices();
  const videoDevices = devices.filter((d) => d.kind === "videoinput");

  for (const dev of videoDevices) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: dev.deviceId } }
      });
      const res = await testStream(s);
      if (res) return res;
    } catch (_) {}
  }

  throw new Error("Rear flashlight not accessible. Allow camera permission in Chrome.");
}

sendBtn.addEventListener("click", async () => {
  const message = messageInput.value.trim();
  if (!message) {
    statusText.textContent = "Enter a message first.";
    return;
  }

  sendBtn.disabled = true;
  let torchSession = null;

  try {
    statusText.textContent = "Starting rear flashlight...";
    torchSession = await getRearTorch();

    const setFlash = async (on) => {
      await torchSession.track.applyConstraints({
        advanced: [{ torch: on }]
      });
    };

    statusText.textContent = "Transmitting...";

    // 1. Start Bit (500ms ON, 180ms OFF)
    await setFlash(true);
    await sleep(500);
    await setFlash(false);
    await sleep(180);

    // 2. Transmit XOR-encrypted bits (1 = 250ms, 0 = 100ms, gap = 160ms)
    for (let i = 0; i < message.length; i++) {
      const encryptedByte = message.charCodeAt(i) ^ SECRET_KEY;

      for (let bitPos = 7; bitPos >= 0; bitPos--) {
        const bit = (encryptedByte >> bitPos) & 1;

        await setFlash(true);
        await sleep(bit === 1 ? 250 : 100);
        await setFlash(false);
        await sleep(160);
      }
    }

    statusText.textContent = `Sent: "${message}"`;
  } catch (err) {
    statusText.textContent = err.message;
  } finally {
    if (torchSession) {
      await torchSession.track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
      torchSession.stream.getTracks().forEach((t) => t.stop());
      hiddenVideo.srcObject = null;
    }
    sendBtn.disabled = false;
  }
});
