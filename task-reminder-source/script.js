/* Task Reminder
   Catatan: pemeriksaan waktu menggunakan timer saat halaman terbuka.
   localStorage menyimpan tugas, tetapi browser tidak menjalankan timer
   JavaScript setelah tab/browser ditutup.
*/
const STORAGE_KEY = "taskReminder.tasks.v1";
const $ = (selector) => document.querySelector(selector);

let tasks = loadTasks();
let activeTab = "active";
let audioContext = null;
const notifiedThisSession = new Set();

const taskForm = $("#taskForm");
const reminderRows = $("#reminderRows");
const taskList = $("#taskList");
const formMessage = $("#formMessage");

function loadTasks() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error("Data tugas tidak dapat dibaca:", error);
    return [];
  }
}

function saveTasks() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

function makeId() {
  return (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
}

function formatDate(dateValue) {
  if (!dateValue) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit"
  }).format(new Date(dateValue));
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[char]));
}

function setTodayLabel() {
  $("#todayLabel").textContent = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric"
  }).format(new Date());
}

// Tambahkan satu baris jadwal pengingat yang dapat dihapus.
function addReminderRow(value = "", repeat = 1, interval = 5) {
  const row = document.createElement("div");
  row.className = "reminder-row";
  row.innerHTML = `
    <div class="reminder-row-top">
      <span>WAKTU PENGINGAT</span>
      <button class="remove-reminder" type="button" aria-label="Hapus jadwal">×</button>
    </div>
    <input class="reminder-date" type="datetime-local" aria-label="Tanggal dan waktu pengingat" value="${escapeHTML(value)}">
    <div class="reminder-options">
      <div><label>Frekuensi</label>
        <select class="reminder-repeat" aria-label="Frekuensi pengulangan">
          <option value="1" ${repeat === 1 ? "selected" : ""}>1 kali</option>
          <option value="2" ${repeat === 2 ? "selected" : ""}>2 kali</option>
          <option value="3" ${repeat === 3 ? "selected" : ""}>3 kali</option>
        </select>
      </div>
      <div><label>Jarak pengulangan</label>
        <select class="reminder-interval" aria-label="Jarak pengulangan">
          <option value="5" ${interval === 5 ? "selected" : ""}>5 menit</option>
          <option value="10" ${interval === 10 ? "selected" : ""}>10 menit</option>
          <option value="15" ${interval === 15 ? "selected" : ""}>15 menit</option>
          <option value="30" ${interval === 30 ? "selected" : ""}>30 menit</option>
          <option value="60" ${interval === 60 ? "selected" : ""}>1 jam</option>
        </select>
      </div>
    </div>`;
  row.querySelector(".remove-reminder").addEventListener("click", () => row.remove());
  reminderRows.appendChild(row);
}

function collectReminders(deadline) {
  const rows = [...reminderRows.querySelectorAll(".reminder-row")];
  const reminders = [];
  for (const row of rows) {
    const value = row.querySelector(".reminder-date").value;
    if (!value) continue;
    const at = new Date(value).getTime();
    if (!Number.isFinite(at)) throw new Error("Periksa tanggal pengingat.");
    if (at >= deadline) throw new Error("Waktu pengingat harus lebih awal daripada deadline.");
    reminders.push({
      id: makeId(),
      at,
      repeat: Number(row.querySelector(".reminder-repeat").value),
      intervalMinutes: Number(row.querySelector(".reminder-interval").value),
      sent: 0,
      nextAt: at
    });
  }
  if (rows.length > 0 && reminders.length === 0) {
    throw new Error("Isi waktu pengingat atau hapus baris pengingat yang kosong.");
  }
  return reminders;
}

taskForm.addEventListener("submit", (event) => {
  event.preventDefault();
  formMessage.textContent = "";
  try {
    const title = $("#taskTitle").value.trim();
    const description = $("#taskDescription").value.trim();
    const deadlineValue = $("#taskDeadline").value;
    const deadline = new Date(deadlineValue).getTime();

    if (!title) throw new Error("Nama tugas wajib diisi.");
    if (!deadlineValue || !Number.isFinite(deadline)) throw new Error("Pilih deadline yang valid.");
    if (deadline <= Date.now()) throw new Error("Deadline harus berada di masa mendatang.");

    const reminders = collectReminders(deadline);
    tasks.unshift({
      id: makeId(), title, description, deadline,
      reminders, completed: false, createdAt: Date.now(),
      deadlineNotified: false
    });
    saveTasks();
    taskForm.reset();
    reminderRows.innerHTML = "";
    addReminderRow();
    render();
    formMessage.textContent = "Tugas berhasil disimpan.";
  } catch (error) {
    formMessage.textContent = error.message;
    formMessage.style.color = "var(--red)";
  }
});

$("#addReminderBtn").addEventListener("click", () => addReminderRow());

function getTaskStatus(task) {
  const remaining = task.deadline - Date.now();
  if (remaining <= 0) return "overdue";
  if (remaining <= 24 * 60 * 60 * 1000) return "warning";
  return "safe";
}

function countdown(deadline) {
  const diff = deadline - Date.now();
  if (diff <= 0) {
    const late = Math.abs(diff);
    const days = Math.floor(late / 86400000);
    const hours = Math.floor((late % 86400000) / 3600000);
    return `Terlambat ${days ? `${days} hari ` : ""}${hours} jam`;
  }
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);
  if (days > 0) return `${days} hari ${hours} jam lagi`;
  if (hours > 0) return `${hours} jam ${minutes} menit lagi`;
  return `${minutes} menit ${seconds} detik lagi`;
}

function nextReminderLabel(task) {
  const upcoming = task.reminders
    .filter((reminder) => reminder.sent < reminder.repeat && reminder.nextAt > Date.now())
    .sort((a, b) => a.nextAt - b.nextAt)[0];
  return upcoming ? formatDate(upcoming.nextAt) : "Tidak ada jadwal berikutnya";
}

function render() {
  const active = tasks.filter((task) => !task.completed);
  const completed = tasks.filter((task) => task.completed);
  $("#activeCount").textContent = active.length;
  $("#completedCount").textContent = completed.length;
  $("#soonCount").textContent = active.filter((task) =>
    task.deadline > Date.now() && task.deadline - Date.now() <= 24 * 60 * 60 * 1000
  ).length;

  const visible = activeTab === "active" ? active : completed;
  if (!visible.length) {
    taskList.innerHTML = `<div class="empty-state"><div class="empty-icon">${activeTab === "active" ? "🗒️" : "🎉"}</div>
      <strong>${activeTab === "active" ? "Belum ada tugas aktif" : "Belum ada tugas selesai"}</strong>
      <p>${activeTab === "active" ? "Tambahkan tugas pertamamu melalui formulir." : "Tugas yang kamu selesaikan akan muncul di sini."}</p></div>`;
    return;
  }

  taskList.innerHTML = visible.map((task) => {
    const status = task.completed ? "completed" : getTaskStatus(task);
    const statusText = task.completed ? "Selesai" :
      status === "overdue" ? "Terlambat" : status === "warning" ? "Segera deadline" : "Aman";
    return `<article class="task-card ${status}">
      <div class="task-card-top">
        <div><h3 class="task-title">${escapeHTML(task.title)}</h3>
          ${task.description ? `<p class="task-description">${escapeHTML(task.description)}</p>` : ""}
        </div>
        <span class="status-pill ${status}">${statusText}</span>
      </div>
      <div class="task-meta">
        <div><div class="meta-label">DEADLINE</div><div class="meta-value">${formatDate(task.deadline)}</div></div>
        <div><div class="meta-label">HITUNG MUNDUR</div><div class="meta-value countdown ${status}">${task.completed ? "Sudah diselesaikan" : countdown(task.deadline)}</div></div>
        <div><div class="meta-label">PENGINGAT BERIKUTNYA</div><div class="meta-value">${task.completed ? "-" : nextReminderLabel(task)}</div></div>
        <div><div class="meta-label">JUMLAH JADWAL</div><div class="meta-value">${task.reminders.length} jadwal</div></div>
      </div>
      <div class="task-actions">
        ${task.completed
          ? `<button class="small-button" data-action="reopen" data-id="${task.id}">Pulihkan</button>`
          : `<button class="small-button done" data-action="complete" data-id="${task.id}">✓ Selesai</button>`}
        <button class="small-button delete" data-action="delete" data-id="${task.id}">Hapus</button>
      </div>
    </article>`;
  }).join("");
}

taskList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const task = tasks.find((item) => item.id === button.dataset.id);
  if (!task) return;

  if (button.dataset.action === "delete") {
    if (!confirm(`Hapus tugas "${task.title}"?`)) return;
    tasks = tasks.filter((item) => item.id !== task.id);
  } else if (button.dataset.action === "complete") {
    task.completed = true;
    task.completedAt = Date.now();
  } else if (button.dataset.action === "reopen") {
    task.completed = false;
    delete task.completedAt;
  }
  saveTasks();
  render();
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    activeTab = tab.dataset.tab;
    document.querySelectorAll(".tab").forEach((item) => {
      const selected = item === tab;
      item.classList.toggle("active", selected);
      item.setAttribute("aria-selected", String(selected));
    });
    render();
  });
});

// Minta izin melalui interaksi pengguna, karena browser dapat memblokir prompt otomatis.
async function requestNotificationPermission() {
  if (!("Notification" in window)) {
    alert("Browser ini tidak mendukung Web Notification API.");
    return;
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      $("#enableNotificationsBtn").textContent = "✓ Notifikasi aktif";
      showToast("Notifikasi aktif", "Browser diizinkan menampilkan pemberitahuan.", null, false);
    } else if (permission === "denied") {
      alert("Izin notifikasi ditolak. Ubah izin situs melalui pengaturan browser jika ingin mengaktifkannya.");
    }
  } catch (error) {
    console.error("Permintaan izin notifikasi gagal:", error);
  }
}

$("#enableNotificationsBtn").addEventListener("click", requestNotificationPermission);
$("#grantNotificationBtn").addEventListener("click", async () => {
  await requestNotificationPermission();
  $("#notificationModal").classList.add("hidden");
});
$("#laterNotificationBtn").addEventListener("click", () => $("#notificationModal").classList.add("hidden"));

function playAlarm() {
  // Suara sederhana dibuat dari Web Audio API, tanpa file audio eksternal.
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    audioContext = audioContext || new AudioContextClass();
    if (audioContext.state === "suspended") audioContext.resume();
    [0, 0.28, 0.56].forEach((delay) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, audioContext.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.18, audioContext.currentTime + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + delay + 0.18);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(audioContext.currentTime + delay);
      oscillator.stop(audioContext.currentTime + delay + 0.2);
    });
  } catch (error) {
    console.warn("Audio tidak dapat diputar:", error);
  }
}

function sendBrowserNotification(title, body, tag) {
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      const notification = new Notification(title, { body, tag });
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
    } catch (error) {
      // Sebagian browser/perangkat membatasi Notification constructor.
      console.warn("Notifikasi browser tidak dapat ditampilkan:", error);
    }
  }
}

function showToast(title, message, taskId, withSnooze = true) {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.innerHTML = `<strong>${escapeHTML(title)}</strong><p>${escapeHTML(message)}</p>
    <div class="toast-actions">
      ${withSnooze && taskId ? `<button class="small-button" data-toast-action="snooze">Tunda 5 menit</button>` : ""}
      ${taskId ? `<button class="small-button done" data-toast-action="complete">Tandai selesai</button>` : ""}
      <button class="small-button" data-toast-action="close">Tutup</button>
    </div>`;
  toast.addEventListener("click", (event) => {
    const action = event.target.dataset.toastAction;
    if (!action) return;
    const task = tasks.find((item) => item.id === taskId);
    if (action === "snooze" && task && !task.completed) {
      task.reminders.push({
        id: makeId(), at: Date.now() + 5 * 60 * 1000,
        nextAt: Date.now() + 5 * 60 * 1000, repeat: 1,
        sent: 0, intervalMinutes: 5
      });
      saveTasks();
      render();
      showToast("Pengingat ditunda", "Pengingat baru dijadwalkan 5 menit lagi.", null, false);
    } else if (action === "complete" && task) {
      task.completed = true;
      task.completedAt = Date.now();
      saveTasks();
      render();
    }
    toast.remove();
  });
  $("#toastContainer").appendChild(toast);
  // Toast tidak dibiarkan menumpuk terlalu lama.
  setTimeout(() => toast.remove(), 30000);
}

function triggerReminder(task, reminder, isDeadline = false) {
  const uniqueKey = isDeadline ? `${task.id}-deadline` : `${task.id}-${reminder.id}-${reminder.sent}`;
  if (notifiedThisSession.has(uniqueKey)) return;
  notifiedThisSession.add(uniqueKey);
  const title = isDeadline ? "Deadline tugas telah tiba!" : "Waktunya mengingat tugas!";
  const body = isDeadline ? task.title : `${task.title} — deadline ${formatDate(task.deadline)}`;
  playAlarm();
  sendBrowserNotification(title, body, uniqueKey);
  showToast(title, body, task.id, true);
}

function checkReminders() {
  const now = Date.now();
  let changed = false;
  for (const task of tasks) {
    if (task.completed) continue;
    for (const reminder of task.reminders) {
      if (reminder.sent < reminder.repeat && reminder.nextAt <= now) {
        triggerReminder(task, reminder, false);
        reminder.sent += 1;
        reminder.nextAt = reminder.sent < reminder.repeat
          ? reminder.at + reminder.sent * reminder.intervalMinutes * 60000
          : null;
        changed = true;
      }
    }
    if (!task.deadlineNotified && task.deadline <= now) {
      triggerReminder(task, null, true);
      task.deadlineNotified = true;
      changed = true;
    }
  }
  if (changed) saveTasks();
}

function init() {
  setTodayLabel();
  addReminderRow();
  render();
  if ("Notification" in window && Notification.permission === "granted") {
    $("#enableNotificationsBtn").textContent = "✓ Notifikasi aktif";
  }
  // Prompt izin ditampilkan sekali saat pertama kali dibuka, tetapi hanya setelah halaman siap.
  if ("Notification" in window && Notification.permission === "default" &&
      !sessionStorage.getItem("taskReminder.permissionPromptShown")) {
    sessionStorage.setItem("taskReminder.permissionPromptShown", "yes");
    setTimeout(() => $("#notificationModal").classList.remove("hidden"), 700);
  }
  checkReminders();
  setInterval(() => {
    checkReminders();
    render();
  }, 1000);
}

init();
