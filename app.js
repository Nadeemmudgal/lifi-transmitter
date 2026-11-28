const SECRET_KEY = 0x5A; // Must match Arduino SECRET_KEY
const sendBtn = document.getElementById("sendBtn");
const messageInput = document.getElementById("messageInput");
const modeSelect = document.getElementById("modeSelect");
const statusText = document.getElementById("status");
const screenStrobe = document.getElementById("screenStrobe");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const hiddenVideo = document.createElement("video");
hiddenVideo.setAttribute("playsinline", "");
hiddenVideo.muted = true;
hiddenVideo.style.display = "none";
document.body.appendChild(hiddenVideo);

async function getUniversalTorchTrack() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return null;
  }

  const extractTorchTrack = async (stream) => {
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

    if ("ImageCapture" in window) {
      try {
        const ic = new ImageCapture(track);
        const photoCaps = await ic.getPhotoCapabilities();
        if (photoCaps && photoCaps.fillLightMode && photoCaps.fillLightMode.includes("flash")) {
          return { track, stream };
        }
      } catch (_) {}
    }

    stream.getTracks().forEach((t) => t.stop());
    return null;
  };

  try {
    const envStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } }
    });
    const envResult = await extractTorchTrack(envStream);
    if (envResult) return envResult;

    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoDevices = devices.filter((d) => d.kind === "videoinput");

    for (const dev of videoDevices) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: dev.deviceId } }
        });
        const res = await extractTorchTrack(s);
        if (res) return res;
      } catch (_) {}
    }
  } catch (_) {}

  return null;
}

sendBtn.addEventListener("click", async () => {
  const message = messageInput.value.trim();
  if (!message) {
    statusText.textContent = "Status: Enter a message first.";
    return;
  }

  sendBtn.disabled = true;
  const mode = modeSelect.value;
  let torchSession = null;
  let useScreen = mode === "screen";

  try {
    if (!useScreen) {
      statusText.textContent = "Status: Initializing mobile flashlight...";
      torchSession = await getUniversalTorchTrack();

      if (!torchSession) {
        if (mode === "flash") {
          throw new Error("Hardware LED not supported in this browser. Select 'Screen Flash'.");
        }
        useScreen = true;
      }
    }

    const setLight = async (on) => {
      if (useScreen) {
        screenStrobe.style.backgroundColor = on ? "#FFFFFF" : "#000000";
        screenStrobe.style.color = on ? "#FFFFFF" : "#222222";
      } else {
        await torchSession.track.applyConstraints({
          advanced: [{ torch: on }]
        });
      }
    };

    if (useScreen) {
      screenStrobe.style.display = "flex";
      statusText.textContent = "Status: Transmitting via Screen Flash...";
      await sleep(350);
    } else {
      statusText.textContent = "Status: Transmitting via Fast Rear Flashlight...";
    }

    // 1. Hardware-Safe Fast Start Bit (500ms ON, 180ms OFF)
    await setLight(true);
    await sleep(500);
    await setLight(false);
    await sleep(180);

    // 2. Hardware-Safe Fast Bits (1 = 250ms, 0 = 100ms, gap = 160ms)
    for (let i = 0; i < message.length; i++) {
      const encryptedByte = message.charCodeAt(i) ^ SECRET_KEY;

      for (let bitPos = 7; bitPos >= 0; bitPos--) {
        const bit = (encryptedByte >> bitPos) & 1;

        await setLight(true);
        await sleep(bit === 1 ? 250 : 100);
        await setLight(false);
        await sleep(160);
      }
    }

    statusText.textContent = `Status: Sent "${message}" via ${useScreen ? "Screen Flash" : "Rear Flashlight"}.`;
  } catch (err) {
    statusText.textContent = `Error: ${err.message}`;
  } finally {
    if (torchSession) {
      await torchSession.track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
      torchSession.stream.getTracks().forEach((t) => t.stop());
      hiddenVideo.srcObject = null;
    }
    screenStrobe.style.display = "none";
    sendBtn.disabled = false;
  }
});
