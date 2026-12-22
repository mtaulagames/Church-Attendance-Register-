
"use strict";

/* =====================================================
   CHURCH ATTENDANCE REGISTER
   Android + Web Application
   Native file exports using Capacitor
===================================================== */

const STORAGE_KEY = "CHURCH_ATTENDANCE_DATABASE_V1";
const ADMIN_KEY = "CHURCH_ATTENDANCE_ADMIN_V1";

const $ = id => document.getElementById(id);

const today = () => new Date().toISOString().slice(0, 10);

let db = loadDatabase();
let scanner = null;
let scannerRunning = false;
let scannerStarting = false;
let currentQrMember = null;
let reportData = [];
let lastScan = { value: "", time: 0 };

let nativeFilePlugins = null;

/* =====================================================
   DATABASE
===================================================== */

function defaultDatabase() {
  return {
    church: {
      name: "Church Attendance Register",
      subtitle: "Attendance Management",
      logo: ""
    },
    members: [],
    attendance: [],
    nextMemberNumber: 1
  };
}

function loadDatabase() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return defaultDatabase();

    const parsed = JSON.parse(saved);

    return {
      ...defaultDatabase(),
      ...parsed,
      church: {
        ...defaultDatabase().church,
        ...(parsed.church || {})
      },
      members: Array.isArray(parsed.members)
        ? parsed.members
        : [],
      attendance: Array.isArray(parsed.attendance)
        ? parsed.attendance
        : []
    };

  } catch (error) {
    console.error(error);
    return defaultDatabase();
  }
}

function saveDatabase() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    return true;

  } catch (error) {
    showToast("Unable to save. Browser storage may be full.");
    console.error(error);
    return false;
  }
}

function loadAdmin() {
  return localStorage.getItem(ADMIN_KEY);
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");

  clearTimeout(showToast.timer);

  showToast.timer = setTimeout(() => {
    toast.classList.remove("show");
  }, 3000);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function makeMemberId() {
  const number = db.nextMemberNumber || 1;
  db.nextMemberNumber = number + 1;

  return "MEM-" + String(number).padStart(5, "0");
}

function getMember(id) {
  return db.members.find(member => member.id === id);
}

function getMemberName(id) {
  const member = getMember(id);
  return member ? member.name : "Unknown member";
}

function getMemberLocation(id) {
  const member = getMember(id);
  return member ? member.location : "Unknown";
}

/* =====================================================
   NATIVE FILE EXPORT SYSTEM
   Android uses Capacitor Filesystem + Share.
   Website uses normal browser downloads.
===================================================== */

function isNativeApp() {
  return !!(
    window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === "function" &&
    window.Capacitor.isNativePlatform()
  );
}

async function loadNativeFilePlugins() {
  if (!isNativeApp()) return null;

  if (nativeFilePlugins) return nativeFilePlugins;

  try {
    const [filesystemModule, shareModule] = await Promise.all([
      import("https://esm.sh/@capacitor/filesystem@8"),
      import("https://esm.sh/@capacitor/share@8")
    ]);

    nativeFilePlugins = {
      Filesystem: filesystemModule.Filesystem,
      Share: shareModule.Share
    };

    if (
      !nativeFilePlugins.Filesystem ||
      !nativeFilePlugins.Share
    ) {
      throw new Error("Required Capacitor plugins unavailable.");
    }

    return nativeFilePlugins;

  } catch (error) {
    console.error("Native plugin loading failed:", error);

    throw new Error(
      "Could not load Android file export plugins. Check your internet connection and APK installation."
    );
  }
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 8192;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, i + chunkSize)
    );
  }

  return btoa(binary);
}

function textToBase64(value) {
  return bytesToBase64(
    new TextEncoder().encode(value)
  );
}

function base64ToBlob(base64, mimeType) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new Blob([bytes], {
    type: mimeType
  });
}

async function exportFile(filename, base64, mimeType) {
  try {
    if (isNativeApp()) {
      const plugins = await loadNativeFilePlugins();

      const savedFile = await plugins.Filesystem.writeFile({
        path: filename,
        data: base64,
        directory: "CACHE",
        recursive: true
      });

      await plugins.Share.share({
        title: filename,
        text: "Church Attendance Register export",
        url: savedFile.uri,
        dialogTitle: "Save or share file"
      });

      return true;
    }

    // Browser download
    const blob = base64ToBlob(base64, mimeType);
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 2000);

    showToast("Download started.");
    return true;

  } catch (error) {
    console.error("File export error:", error);

    showToast(
      "Export failed: " +
      (error.message || "Please try again.")
    );

    return false;
  }
}

/* =====================================================
   AUTHENTICATION
===================================================== */

function showLogin() {
  $("loginScreen").classList.remove("hidden");
  $("appShell").classList.add("hidden");

  const adminExists = !!loadAdmin();

  $("firstSetup").classList.toggle("hidden", adminExists);
  $("loginForm").classList.toggle("hidden", !adminExists);

  $("loginChurchName").textContent = db.church.name;

  updateLogo();
}

function showApplication() {
  $("loginScreen").classList.add("hidden");
  $("appShell").classList.remove("hidden");

  updateChurchDisplay();
  refreshAll();
  showPage("dashboard");
}

function setupAdmin() {
  const pin = prompt(
    "Create an administrator PIN (at least 4 digits):"
  );

  if (!pin || !/^\d{4,}$/.test(pin)) {
    alert("Please enter a PIN containing at least 4 digits.");
    return;
  }

  const confirmPin = prompt(
    "Confirm your administrator PIN:"
  );

  if (pin !== confirmPin) {
    alert("PINs do not match.");
    return;
  }

  localStorage.setItem(ADMIN_KEY, pin);

  showToast("Administrator PIN created.");
  showLogin();
}

$("setupAdminBtn").addEventListener("click", setupAdmin);

$("loginForm").addEventListener("submit", event => {
  event.preventDefault();

  const entered = $("adminPin").value;

  if (entered === loadAdmin()) {
    $("adminPin").value = "";
    showApplication();

  } else {
    $("loginMessage").textContent =
      "Incorrect PIN. Please try again.";
  }
});

$("logoutBtn").addEventListener("click", () => {
  stopScanner();
  showLogin();
});

/* =====================================================
   CHURCH PROFILE
===================================================== */

function updateChurchDisplay() {
  const name = db.church.name ||
    "Church Attendance Register";

  const subtitle = db.church.subtitle ||
    "Attendance Management";

  $("topChurchName").textContent = name;
  $("topChurchSubtitle").textContent = subtitle;
  $("appFooterChurchName").textContent = name;
  $("loginChurchName").textContent = name;

  $("churchName").value = db.church.name;
  $("churchSubtitle").value = db.church.subtitle;

  updateLogo();
}

function updateLogo() {
  const logo = db.church.logo || "";

  document.querySelectorAll("[data-church-logo]").forEach(img => {
    img.src = logo;
    img.classList.toggle("hidden", !logo);
  });

  document.querySelectorAll("[data-church-logo-fallback]").forEach(item => {
    item.classList.toggle("hidden", !!logo);
  });

  $("loginLogo").innerHTML = logo
    ? `<img src="${logo}" style="width:100%;height:100%;object-fit:contain;border-radius:50%">`
    : "✚";

  $("churchLogoPreview").src = logo;

  $("churchLogoPreview").classList.toggle("hidden", !logo);
  $("churchLogoPlaceholder").classList.toggle("hidden", !!logo);
}

$("churchForm").addEventListener("submit", event => {
  event.preventDefault();

  db.church.name = $("churchName").value.trim();
  db.church.subtitle = $("churchSubtitle").value.trim();

  if (!db.church.name) {
    showToast("Enter a church name.");
    return;
  }

  if (saveDatabase()) {
    updateChurchDisplay();
    showToast("Church profile saved.");
  }
});

$("churchLogoInput").addEventListener("change", event => {
  const file = event.target.files[0];

  if (!file) return;

  if (!file.type.startsWith("image/")) {
    showToast("Please select an image.");
    return;
  }

  if (file.size > 2 * 1024 * 1024) {
    showToast("Please use a logo smaller than 2 MB.");
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    db.church.logo = reader.result;

    if (saveDatabase()) {
      updateLogo();
      showToast("Church logo uploaded.");
    }
  };

  reader.readAsDataURL(file);
});

$("removeChurchLogo").addEventListener("click", () => {
  if (!confirm("Remove the church logo?")) return;

  db.church.logo = "";
  $("churchLogoInput").value = "";

  saveDatabase();
  updateLogo();

  showToast("Logo removed.");
});

/* =====================================================
   NAVIGATION
===================================================== */

function showPage(pageName) {
  if (scannerRunning && pageName !== "scanner") {
    stopScanner();
  }

  document.querySelectorAll(".page").forEach(page => {
    page.classList.remove("active");
  });

  document.querySelectorAll(".nav-btn").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === pageName
    );
  });

  const target = $("page-" + pageName);

  if (!target) return;

  target.classList.add("active");

  const titles = {
    dashboard: "Dashboard",
    members: "Members",
    qrcodes: "QR Codes",
    scanner: "Attendance Scanner",
    records: "Attendance Records",
    reports: "Reports",
    settings: "Settings"
  };

  $("pageTitle").textContent =
    titles[pageName] || "Dashboard";

  $("sidebar").classList.remove("open");

  if (pageName === "scanner") updateSession();
  if (pageName === "reports") generateReport();
}

document.querySelectorAll(".nav-btn").forEach(button => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

$("menuToggle").addEventListener("click", () => {
  $("sidebar").classList.toggle("open");
});

$("todayLabel").textContent = new Date().toLocaleDateString(
  undefined,
  {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric"
  }
);

/* =====================================================
   MEMBERS
===================================================== */

function openMemberDialog(member = null) {
  $("memberForm").reset();
  $("editMemberId").value = "";

  if (member) {
    $("memberDialogTitle").textContent = "Edit Member";
    $("editMemberId").value = member.id;
    $("memberName").value = member.name;
    $("memberPhone").value = member.phone || "";
    $("memberLocation").value = member.location;

  } else {
    $("memberDialogTitle").textContent = "Add Member";
  }

  $("memberDialog").showModal();
}

$("addMemberBtn").addEventListener("click", () => {
  openMemberDialog();
});

$("closeMemberDialog").addEventListener("click", () => {
  $("memberDialog").close();
});

$("cancelMemberDialog").addEventListener("click", () => {
  $("memberDialog").close();
});

$("memberForm").addEventListener("submit", event => {
  event.preventDefault();

  const id = $("editMemberId").value;
  const name = $("memberName").value.trim();
  const phone = $("memberPhone").value.trim();
  const location = $("memberLocation").value.trim();

  if (!name || !location) {
    showToast("Name and location are required.");
    return;
  }

  if (id) {
    const member = getMember(id);
    if (!member) return;

    member.name = name;
    member.phone = phone;
    member.location = location;

  } else {
    db.members.push({
      id: makeMemberId(),
      name,
      phone,
      location,
      createdAt: new Date().toISOString()
    });
  }

  if (saveDatabase()) {
    $("memberDialog").close();
    refreshAll();

    showToast(id ? "Member updated." : "Member registered.");
  }
});

function renderMembers() {
  const search = $("memberSearch").value.toLowerCase();

  const members = db.members.filter(member =>
    [
      member.id,
      member.name,
      member.phone,
      member.location
    ].join(" ").toLowerCase().includes(search)
  );

  $("membersTable").innerHTML = members.map(member => `
    <tr>
      <td>${escapeHTML(member.id)}</td>
      <td>${escapeHTML(member.name)}</td>
      <td>${escapeHTML(member.phone)}</td>
      <td>${escapeHTML(member.location)}</td>
      <td>
        <button class="table-action" data-edit="${escapeHTML(member.id)}">Edit</button>
        <button class="table-action delete" data-delete="${escapeHTML(member.id)}">Delete</button>
      </td>
    </tr>
  `).join("");

  $("memberCount").textContent = db.members.length;
  $("settingMembers").textContent = db.members.length;
}

$("membersTable").addEventListener("click", event => {
  const editId = event.target.dataset.edit;
  const deleteId = event.target.dataset.delete;

  if (editId) {
    openMemberDialog(getMember(editId));
  }

  if (deleteId) {
    const member = getMember(deleteId);
    if (!member) return;

    if (!confirm(
      `Delete ${member.name}? Their attendance history will remain.`
    )) return;

    db.members = db.members.filter(item => item.id !== deleteId);

    if (saveDatabase()) {
      refreshAll();
      showToast("Member deleted.");
    }
  }
});

$("memberSearch").addEventListener("input", renderMembers);

/* =====================================================
   QR CODES
===================================================== */

function createQr(element, value, size = 130) {
  element.innerHTML = "";

  if (!window.QRCode) {
    element.textContent =
      "QR library unavailable. Connect to the internet.";
    return;
  }

  new QRCode(element, {
    text: value,
    width: size,
    height: size,
    correctLevel: QRCode.CorrectLevel.M
  });
}

function renderQrCodes() {
  const search = $("qrSearch").value.toLowerCase();

  const members = db.members.filter(member =>
    [
      member.id,
      member.name,
      member.location
    ].join(" ").toLowerCase().includes(search)
  );

  $("qrGrid").innerHTML = "";

  members.forEach(member => {
    const card = document.createElement("div");
    card.className = "qr-card";

    const qr = document.createElement("div");
    const name = document.createElement("h3");
    const id = document.createElement("p");
    const location = document.createElement("p");
    const button = document.createElement("button");

    name.textContent = member.name;
    id.textContent = member.id;
    location.textContent = member.location;

    button.textContent = "View / Print";
    button.className = "btn primary";

    card.append(qr, name, id, location, button);
    $("qrGrid").appendChild(card);

    createQr(qr, member.id, 130);

    button.addEventListener("click", () => {
      openQrDialog(member.id);
    });
  });
}

function openQrDialog(id) {
  const member = getMember(id);
  if (!member) return;

  currentQrMember = member;

  $("qrDialogName").textContent = member.name;
  $("largeQrId").textContent = member.id;

  createQr($("largeQr"), member.id, 220);

  $("qrDialog").showModal();
}

$("qrSearch").addEventListener("input", renderQrCodes);

$("closeQrDialog").addEventListener("click", () => {
  $("qrDialog").close();
});

$("closeQrDialog2").addEventListener("click", () => {
  $("qrDialog").close();
});

$("printSingleQr").addEventListener("click", () => {
  if (!currentQrMember) return;

  const canvas = $("largeQr").querySelector("canvas");
  const image = $("largeQr").querySelector("img");

  const src = image
    ? image.src
    : canvas
      ? canvas.toDataURL()
      : "";

  if (!src) {
    showToast("QR code is not ready.");
    return;
  }

  printHtml(`
    <div class="print-qr">
      <h2>${escapeHTML(db.church.name)}</h2>
      <h3>${escapeHTML(currentQrMember.name)}</h3>
      <img src="${src}">
      <h3>${escapeHTML(currentQrMember.id)}</h3>
      <p>${escapeHTML(currentQrMember.location)}</p>
    </div>
  `);
});

$("printAllQR").addEventListener("click", () => {
  if (!db.members.length) {
    showToast("There are no members to print.");
    return;
  }

  const cards = db.members.map(member => `
    <div class="print-qr">
      <h3>${escapeHTML(member.name)}</h3>
      <div class="qr-placeholder" data-qr="${escapeHTML(member.id)}"></div>
      <strong>${escapeHTML(member.id)}</strong>
      <p>${escapeHTML(member.location)}</p>
    </div>
  `).join("");

  const win = window.open("", "_blank");

  if (!win) {
    showToast("Allow pop-ups to print QR codes.");
    return;
  }

  win.document.write(`
    <html>
    <head>
      <title>Member QR Codes</title>
      <style>
        body{font-family:Arial;text-align:center}
        .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}
        .print-qr{border:1px solid #ddd;padding:12px;break-inside:avoid}
        .qr-placeholder{display:flex;justify-content:center;margin:10px}
        @media print{button{display:none}}
      </style>
    </head>
    <body>
      <h1>${escapeHTML(db.church.name)}</h1>
      <div class="grid">${cards}</div>
    </body>
    </html>
  `);

  db.members.forEach(member => {
    const node = win.document.querySelector(
      `[data-qr="${member.id}"]`
    );

    if (node && win.QRCode) {
      new win.QRCode(node, {
        text: member.id,
        width: 120,
        height: 120
      });
    }
  });

  win.document.close();

  setTimeout(() => win.print(), 1200);
});

/* =====================================================
   ATTENDANCE
===================================================== */

$("serviceDate").value = today();

function getSessionKey() {
  const service = $("serviceName").value.trim();
  const date = $("serviceDate").value;

  if (!service || !date) return "";

  return `${date} | ${service}`;
}

function updateSession() {
  const key = getSessionKey();

  $("sessionKeyPreview").textContent =
    key || "Enter service and date";

  const entries = getSessionEntries();

  $("sessionCount").textContent =
    `${entries.length} present`;

  $("sessionAttendance").innerHTML = entries.map(entry => `
    <tr>
      <td>${escapeHTML(getMemberName(entry.memberId))}</td>
      <td>${escapeHTML(getMemberLocation(entry.memberId))}</td>
      <td>${escapeHTML(entry.time)}</td>
    </tr>
  `).join("");
}

function getSessionEntries() {
  const key = getSessionKey();

  if (!key) return [];

  return db.attendance.filter(entry =>
    entry.date === $("serviceDate").value &&
    entry.service === $("serviceName").value.trim()
  );
}

$("serviceName").addEventListener("input", updateSession);
$("serviceDate").addEventListener("change", updateSession);

function recordAttendance(rawValue) {
  const value = String(rawValue || "").trim().toUpperCase();

  const service = $("serviceName").value.trim();
  const date = $("serviceDate").value;

  if (!service || !date) {
    showToast("Enter the service name and date first.");
    return false;
  }

  const member = db.members.find(item =>
    item.id.toUpperCase() === value
  );

  if (!member) {
    showToast("Member ID not found.");
    return false;
  }

  const duplicate = db.attendance.some(entry =>
    entry.memberId === member.id &&
    entry.service === service &&
    entry.date === date
  );

  if (duplicate) {
    showToast(
      `${member.name} is already recorded for this service.`
    );

    updateSession();
    return false;
  }

  const now = new Date();

  db.attendance.push({
    id: "ATT-" + Date.now() + "-" +
      Math.floor(Math.random() * 1000),
    memberId: member.id,
    service,
    date,
    time: now.toLocaleTimeString(),
    timestamp: now.toISOString()
  });

  if (saveDatabase()) {
    showToast(`Attendance recorded: ${member.name}`);

    updateSession();
    refreshDashboard();
    renderRecords();

    return true;
  }

  return false;
}

$("manualScanForm").addEventListener("submit", event => {
  event.preventDefault();

  const value = $("manualQrValue").value;

  if (recordAttendance(value)) {
    $("manualQrValue").value = "";
  }
});

/* =====================================================
   CAMERA SCANNER
===================================================== */

function getCameraErrorMessage(error) {
  const name = error?.name || "";
  const message = String(error?.message || "").toLowerCase();

  if (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    name === "SecurityError"
  ) {
    return "Camera permission denied. Allow camera access for this app in Android settings.";
  }

  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError"
  ) {
    return "No camera was found on this device.";
  }

  if (
    name === "NotReadableError" ||
    name === "TrackStartError"
  ) {
    return "The camera is busy or being used by another application. Close other camera apps and try again.";
  }

  if (
    name === "OverconstrainedError" ||
    name === "ConstraintNotSatisfiedError"
  ) {
    return "The selected camera does not support the requested settings. Try again.";
  }

  if (
    message.includes("permission") ||
    message.includes("denied")
  ) {
    return "Camera permission was denied. Allow camera access for this app.";
  }

  if (
    message.includes("secure") ||
    message.includes("https")
  ) {
    return "Camera access requires a secure HTTPS connection.";
  }

  return "Could not start camera. Check camera permission and try again.";
}

async function startScanner() {
  if (scannerRunning || scannerStarting) return;

  if (!getSessionKey()) {
    showToast("Enter service name and date first.");
    return;
  }

  if (!window.Html5Qrcode) {
    $("scannerStatus").textContent =
      "QR scanner library is unavailable. Connect to the internet and try again.";

    showToast("Scanner library unavailable. Connect to the internet.");
    return;
  }

  if (window.isSecureContext === false) {
    $("scannerStatus").textContent =
      "Camera access requires a secure HTTPS connection.";

    showToast("Open the app using its HTTPS address.");
    return;
  }

  if (
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    $("scannerStatus").textContent =
      "This application cannot access the camera. Check Android app camera permissions.";

    showToast("Camera access is unavailable in this app.");
    return;
  }

  scannerStarting = true;

  $("scannerStatus").textContent =
    "Requesting camera permission...";

  let permissionStream = null;

  try {
    permissionStream =
      await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: {
            ideal: "environment"
          }
        },
        audio: false
      });

    permissionStream.getTracks().forEach(track => {
      track.stop();
    });

    permissionStream = null;

    $("scannerStatus").textContent =
      "Detecting available cameras...";

    let selectedCamera = null;

    try {
      const cameras = await Html5Qrcode.getCameras();

      if (cameras && cameras.length) {
        selectedCamera =
          cameras.find(camera =>
            /back|rear|environment|world/i.test(camera.label)
          ) || cameras[cameras.length - 1];
      }

    } catch (cameraError) {
      console.warn(
        "Could not enumerate cameras:",
        cameraError
      );
    }

    scanner = new Html5Qrcode("reader");

    $("scannerStatus").textContent = "Starting camera...";

    const cameraConfig = selectedCamera
      ? selectedCamera.id
      : { facingMode: "environment" };

    await scanner.start(
      cameraConfig,
      {
        fps: 10,
        qrbox: {
          width: 230,
          height: 230
        }
      },
      decodedText => {
        const now = Date.now();

        if (
          decodedText === lastScan.value &&
          now - lastScan.time < 3000
        ) {
          return;
        }

        lastScan = {
          value: decodedText,
          time: now
        };

        recordAttendance(decodedText);
      },
      () => {}
    );

    scannerRunning = true;

    $("scannerStatus").textContent =
      "Camera scanner is running. Point the camera at a member QR code.";

  } catch (error) {
    console.error("Camera scanner error:", error);

    if (permissionStream) {
      permissionStream.getTracks().forEach(track => {
        track.stop();
      });
    }

    if (scanner) {
      try {
        await scanner.clear();
      } catch (clearError) {
        console.warn("Scanner cleanup error:", clearError);
      }
    }

    scanner = null;
    scannerRunning = false;

    const errorMessage = getCameraErrorMessage(error);

    $("scannerStatus").textContent = errorMessage;

    showToast("Camera could not start. Check camera permission.");

  } finally {
    scannerStarting = false;
  }
}

async function stopScanner() {
  if (scannerStarting) {
    $("scannerStatus").textContent =
      "Camera is still starting. Please wait before stopping.";
    return;
  }

  if (!scanner) {
    scannerRunning = false;
    $("scannerStatus").textContent = "Scanner is stopped.";
    return;
  }

  try {
    if (scannerRunning) {
      await scanner.stop();
    }

    await scanner.clear();

  } catch (error) {
    console.error("Error stopping scanner:", error);

  } finally {
    scannerRunning = false;
    scanner = null;

    $("scannerStatus").textContent = "Scanner is stopped.";
  }
}

$("startScanner").addEventListener("click", startScanner);
$("stopScanner").addEventListener("click", stopScanner);

/* =====================================================
   DASHBOARD AND LOCATION SUMMARY
===================================================== */

function getTodayEntries() {
  return db.attendance.filter(entry =>
    entry.date === today()
  );
}

function buildLocationSummary(entries) {
  const counts = {};

  entries.forEach(entry => {
    const location = getMemberLocation(entry.memberId);

    if (!counts[location]) {
      counts[location] = new Set();
    }

    counts[location].add(entry.memberId);
  });

  return Object.entries(counts)
    .map(([location, members]) => ({
      location,
      count: members.size
    }))
    .sort((a, b) => b.count - a.count);
}

function renderLocationSummary(containerId, entries) {
  const container = $(containerId);
  const summary = buildLocationSummary(entries);

  if (!summary.length) {
    container.innerHTML =
      "<p>No attendance recorded for this period.</p>";
    return;
  }

  container.innerHTML = summary.map(item => `
    <div class="location-card">
      <span>${escapeHTML(item.location)}</span>
      <strong>${item.count}</strong>
      <span>Members present</span>
    </div>
  `).join("");
}

function refreshDashboard() {
  const todayEntries = getTodayEntries();

  const uniqueToday = new Set(
    todayEntries.map(item => item.memberId)
  );

  $("statMembers").textContent = db.members.length;
  $("statToday").textContent = uniqueToday.size;
  $("statEntries").textContent = db.attendance.length;

  const rate = db.members.length
    ? Math.round(
        (uniqueToday.size / db.members.length) * 100
      )
    : 0;

  $("statRate").textContent = rate + "%";

  renderLocationSummary(
    "dashboardLocationSummary",
    todayEntries
  );

  const recent = [...db.attendance]
    .sort((a, b) =>
      new Date(b.timestamp) - new Date(a.timestamp)
    )
    .slice(0, 10);

  $("recentAttendance").innerHTML = recent.map(entry => `
    <tr>
      <td>${escapeHTML(getMemberName(entry.memberId))}</td>
      <td>${escapeHTML(getMemberLocation(entry.memberId))}</td>
      <td>${escapeHTML(entry.service)}</td>
      <td>${escapeHTML(entry.date)}</td>
      <td>${escapeHTML(entry.time)}</td>
    </tr>
  `).join("");
}

/* =====================================================
   ATTENDANCE RECORDS
===================================================== */

function filteredRecords() {
  const search = $("recordSearch").value.toLowerCase();
  const from = $("recordFrom").value;
  const to = $("recordTo").value;

  return [...db.attendance]
    .filter(entry => {
      const member = getMember(entry.memberId);

      const text = [
        entry.memberId,
        member?.name,
        member?.location,
        entry.service,
        entry.date
      ].join(" ").toLowerCase();

      return text.includes(search) &&
        (!from || entry.date >= from) &&
        (!to || entry.date <= to);
    })
    .sort((a, b) =>
      new Date(b.timestamp) - new Date(a.timestamp)
    );
}

function renderRecords() {
  const records = filteredRecords();

  $("recordsTable").innerHTML = records.map(entry => `
    <tr>
      <td>${escapeHTML(entry.memberId)}</td>
      <td>${escapeHTML(getMemberName(entry.memberId))}</td>
      <td>${escapeHTML(getMemberLocation(entry.memberId))}</td>
      <td>${escapeHTML(entry.service)}</td>
      <td>${escapeHTML(entry.date)}</td>
      <td>${escapeHTML(entry.time)}</td>
      <td>
        <button class="table-action delete" data-remove-entry="${escapeHTML(entry.id)}">
          Delete
        </button>
      </td>
    </tr>
  `).join("");
}

["recordSearch", "recordFrom", "recordTo"].forEach(id => {
  $(id).addEventListener("input", renderRecords);
});

$("clearRecordFilters").addEventListener("click", () => {
  $("recordSearch").value = "";
  $("recordFrom").value = "";
  $("recordTo").value = "";

  renderRecords();
});

$("recordsTable").addEventListener("click", event => {
  const id = event.target.dataset.removeEntry;

  if (!id) return;

  if (!confirm("Delete this attendance entry?")) return;

  db.attendance = db.attendance.filter(
    entry => entry.id !== id
  );

  if (saveDatabase()) {
    refreshAll();
    showToast("Attendance entry deleted.");
  }
});

/* =====================================================
   REPORTS
===================================================== */

function generateReport() {
  const from = $("reportFrom").value;
  const to = $("reportTo").value;
  const service = $("reportService").value;

  reportData = db.attendance.filter(entry =>
    (!from || entry.date >= from) &&
    (!to || entry.date <= to) &&
    (!service || entry.service === service)
  );

  const unique = new Set(
    reportData.map(entry => entry.memberId)
  );

  const services = new Set(
    reportData.map(entry => entry.service)
  );

  $("reportEntries").textContent = reportData.length;
  $("reportUnique").textContent = unique.size;
  $("reportServices").textContent = services.size;

  $("reportPeriod").textContent = from || to
    ? `${from || "..."} to ${to || "..."}`
    : "All dates";

  renderLocationSummary(
    "reportLocationSummary",
    reportData
  );

  $("reportTable").innerHTML = reportData.map(entry => `
    <tr>
      <td>${escapeHTML(entry.memberId)}</td>
      <td>${escapeHTML(getMemberName(entry.memberId))}</td>
      <td>${escapeHTML(getMemberLocation(entry.memberId))}</td>
      <td>${escapeHTML(entry.service)}</td>
      <td>${escapeHTML(entry.date)}</td>
      <td>${escapeHTML(entry.time)}</td>
    </tr>
  `).join("");
}

$("generateReport").addEventListener("click", generateReport);

function reportRows() {
  return reportData.map(entry => [
    entry.memberId,
    getMemberName(entry.memberId),
    getMemberLocation(entry.memberId),
    entry.service,
    entry.date,
    entry.time
  ]);
}

function reportHead() {
  return [[
    "Member ID",
    "Member",
    "Location",
    "Service",
    "Date",
    "Time"
  ]];
}

/* =====================================================
   EXCEL EXPORT
===================================================== */

$("exportExcel").addEventListener("click", async () => {
  if (!window.XLSX) {
    showToast(
      "Excel library unavailable. Connect to the internet."
    );
    return;
  }

  try {
    const workbook = XLSX.utils.book_new();

    const reportSheet = XLSX.utils.aoa_to_sheet([
      ["Church", db.church.name],
      ["Report Period", $("reportPeriod").textContent],
      [],
      ...reportHead(),
      ...reportRows()
    ]);

    const locationSheet = XLSX.utils.aoa_to_sheet([
      ["Location", "Unique Members Present"],
      ...buildLocationSummary(reportData).map(item => [
        item.location,
        item.count
      ])
    ]);

    XLSX.utils.book_append_sheet(
      workbook,
      reportSheet,
      "Attendance"
    );

    XLSX.utils.book_append_sheet(
      workbook,
      locationSheet,
      "By Location"
    );

    const base64 = XLSX.write(workbook, {
      bookType: "xlsx",
      type: "base64"
    });

    await exportFile(
      "Church_Attendance_Report.xlsx",
      base64,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

  } catch (error) {
    console.error("Excel export error:", error);
    showToast("Could not generate Excel report.");
  }
});

/* =====================================================
   PDF EXPORT
===================================================== */

$("exportPdf").addEventListener("click", async () => {
  if (!window.jspdf) {
    showToast(
      "PDF library unavailable. Connect to the internet."
    );
    return;
  }

  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    doc.setFontSize(16);
    doc.text(db.church.name, 14, 17);

    doc.setFontSize(10);

    doc.text(
      "Attendance Report: " +
      $("reportPeriod").textContent,
      14,
      25
    );

    doc.autoTable({
      startY: 32,
      head: reportHead(),
      body: reportRows(),
      styles: {
        fontSize: 8
      }
    });

    const y = doc.lastAutoTable.finalY + 12;

    doc.setFontSize(12);
    doc.text("Attendance by Location", 14, y);

    doc.autoTable({
      startY: y + 5,
      head: [[
        "Location",
        "Unique Members Present"
      ]],
      body: buildLocationSummary(reportData).map(item => [
        item.location,
        item.count
      ]),
      styles: {
        fontSize: 9
      }
    });

    const dataUri = doc.output("datauristring");

    const base64 = dataUri.substring(
      dataUri.indexOf(",") + 1
    );

    await exportFile(
      "Church_Attendance_Report.pdf",
      base64,
      "application/pdf"
    );

  } catch (error) {
    console.error("PDF export error:", error);
    showToast("Could not generate PDF report.");
  }
});

/* =====================================================
   PRINT REPORT
===================================================== */

$("printReport").addEventListener("click", () => {
  showPage("reports");
  window.print();
});

/* =====================================================
   CSV EXPORT
===================================================== */

$("exportRecordsCsv").addEventListener("click", async () => {
  const rows = [
    [
      "Member ID",
      "Member",
      "Location",
      "Service",
      "Date",
      "Time"
    ],
    ...filteredRecords().map(entry => [
      entry.memberId,
      getMemberName(entry.memberId),
      getMemberLocation(entry.memberId),
      entry.service,
      entry.date,
      entry.time
    ])
  ];

  const csv = rows.map(row =>
    row.map(value =>
      `"${String(value ?? "").replace(/"/g, '""')}"`
    ).join(",")
  ).join("\r\n");

  const base64 = textToBase64("\uFEFF" + csv);

  await exportFile(
    "Church_Attendance_Records.csv",
    base64,
    "text/csv;charset=utf-8"
  );
});

/* =====================================================
   PRINT HELPER
===================================================== */

function printHtml(content) {
  const win = window.open("", "_blank");

  if (!win) {
    showToast("Allow pop-ups to print.");
    return;
  }

  win.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Print</title>
      <style>
        body{font-family:Arial;text-align:center;padding:25px}
        .print-qr{padding:20px;break-inside:avoid}
        img{max-width:220px}
      </style>
    </head>
    <body>${content}</body>
    </html>
  `);

  win.document.close();

  setTimeout(() => win.print(), 500);
}

/* =====================================================
   ADMIN PIN
===================================================== */

$("pinForm").addEventListener("submit", event => {
  event.preventDefault();

  const oldPin = $("oldPin").value;
  const newPin = $("newPin").value;

  if (oldPin !== loadAdmin()) {
    showToast("Current PIN is incorrect.");
    return;
  }

  if (!/^\d{4,}$/.test(newPin)) {
    showToast("New PIN must contain at least 4 digits.");
    return;
  }

  localStorage.setItem(ADMIN_KEY, newPin);

  $("pinForm").reset();

  showToast("Administrator PIN changed.");
});

/* =====================================================
   DATABASE BACKUP
===================================================== */

$("backupBtn").addEventListener("click", async () => {
  try {
    const backup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      database: db
    };

    const json = JSON.stringify(backup, null, 2);
    const base64 = textToBase64(json);

    await exportFile(
      "Church_Attendance_Backup_" + today() + ".json",
      base64,
      "application/json"
    );

  } catch (error) {
    console.error("Backup error:", error);
    showToast("Could not create database backup.");
  }
});

/* =====================================================
   RESTORE DATABASE
===================================================== */

$("restoreFile").addEventListener("change", event => {
  const file = event.target.files[0];

  if (!file) return;

  const reader = new FileReader();

  reader.onload = () => {
    try {
      const backup = JSON.parse(reader.result);
      const restored = backup.database || backup;

      if (
        !restored ||
        !Array.isArray(restored.members) ||
        !Array.isArray(restored.attendance)
      ) {
        throw new Error("Invalid backup format");
      }

      if (!confirm(
        "Restore this backup? Current application data will be replaced."
      )) {
        return;
      }

      db = {
        ...defaultDatabase(),
        ...restored,
        church: {
          ...defaultDatabase().church,
          ...(restored.church || {})
        }
      };

      if (saveDatabase()) {
        refreshAll();
        updateChurchDisplay();

        showToast("Backup restored successfully.");
      }

    } catch (error) {
      console.error(error);
      showToast("Invalid backup file.");

    } finally {
      $("restoreFile").value = "";
    }
  };

  reader.readAsText(file);
});

/* =====================================================
   CLEAR DATA
===================================================== */

$("clearDataBtn").addEventListener("click", () => {
  const confirmation = prompt(
    'This will erase all members and attendance records. Type DELETE to confirm.'
  );

  if (confirmation !== "DELETE") return;

  db.members = [];
  db.attendance = [];
  db.nextMemberNumber = 1;

  if (saveDatabase()) {
    refreshAll();
    showToast("Member and attendance data cleared.");
  }
});

/* =====================================================
   REFRESH APPLICATION
===================================================== */

function refreshAll() {
  renderMembers();
  renderQrCodes();
  renderRecords();
  refreshDashboard();
  updateSession();

  $("settingMembers").textContent = db.members.length;
  $("settingEntries").textContent = db.attendance.length;

  const currentService = $("reportService").value;

  const services = [...new Set(
    db.attendance.map(entry => entry.service)
  )].sort();

  $("reportService").innerHTML =
    '<option value="">All Services</option>' +
    services.map(service =>
      `<option value="${escapeHTML(service)}">${escapeHTML(service)}</option>`
    ).join("");

  $("reportService").value =
    services.includes(currentService)
      ? currentService
      : "";

  generateReport();
}

/* =====================================================
   START APPLICATION
===================================================== */

function startApplication() {
  updateChurchDisplay();

  if (loadAdmin()) {
    showLogin();
  } else {
    showLogin();
    $("firstSetup").classList.remove("hidden");
  }
}

startApplication();
