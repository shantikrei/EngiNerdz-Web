
import {
  auth,
  googleProvider,
  db,
  realtimeDB
} from "./firebase-config.js";

import {
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  addDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

import {
  ref,
  push,
  set,
  get,
  remove,
  onValue,
  query as dbQuery,
  limitToLast
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

/* =====================================
   GLOBAL VARIABLES
===================================== */

let currentUser = null;
let studentProfile = null;
let selectedMode = "solo";
let selectedSubject = "";
let activeChatListener = null;
let activeQuizListener = null;
let quizQuestions = [];
let currentQuestion = 0;
let quizScore = 0;
let quizStartedAt = null;
let quizTimerInterval = null;

const $ = (id) => document.getElementById(id);

function notify(message) {
  const toast = $("toast");

  if (!toast) {
    console.log(message);
    return;
  }

  toast.textContent = message;
  toast.classList.add("show");

  setTimeout(() => {
    toast.classList.remove("show");
  }, 3000);
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function getSection() {
  return studentProfile?.section || "";
}

function getStudentName() {
  return studentProfile?.name || currentUser?.displayName || "Student";
}

function normalizeGroupPart(value = "") {
  return String(value).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function getSectionChatKey(profile = studentProfile) {
  return `${normalizeGroupPart(profile?.course || "unknown-course")}__${normalizeGroupPart(profile?.section || "unassigned")}`;
}

/* =====================================
   NAVIGATION
===================================== */

document.querySelectorAll(".nav-link").forEach((button) => {
  button.addEventListener("click", () => {
    showPage(button.dataset.page);
  });
});

document.querySelectorAll("[data-go]").forEach((button) => {
  button.addEventListener("click", () => {
    showPage(button.dataset.go);
  });
});

function showPage(pageId) {
  document.querySelectorAll(".page").forEach((page) => {
    page.classList.remove("active");
  });

  document.querySelectorAll(".nav-link").forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.page === pageId
    );
  });

  const selectedPage = $(pageId);

  if (selectedPage) {
    selectedPage.classList.add("active");
  }

  if (pageId === "classmates") loadStudents();
  if (pageId === "leaderboard") loadLeaderboard();
  if (pageId === "announcements") loadAnnouncements();
}

/* =====================================
   GOOGLE AUTHENTICATION + APP ACCESS
===================================== */

function showWelcomeScreen() {
  // This build's index.html does not contain the dedicated authScreen markup.
  // Fall back to the visible dashboard shell and its Google Sign In button
  // instead of hiding every page and leaving a blank white screen.
  const hasWelcomeMarkup = Boolean($("authScreen"));
  $("authScreen")?.classList.remove("hidden");
  $("registrationScreen")?.classList.add("hidden");
  if (hasWelcomeMarkup) {
    document.querySelector(".topbar")?.classList.add("hidden");
    document.querySelector(".app-layout")?.classList.add("hidden");
  } else {
    document.querySelector(".topbar")?.classList.remove("hidden");
    document.querySelector(".app-layout")?.classList.remove("hidden");
    $("signInBtn")?.classList.remove("hidden");
    $("signOutBtn")?.classList.add("hidden");
    showPage("dashboard");
  }
}

function showRegistrationScreen() {
  // Registration markup is absent in this ZIP; keep the profile form available
  // in the dashboard rather than hiding the entire application.
  if (!$("registrationScreen")) {
    document.querySelector(".topbar")?.classList.remove("hidden");
    document.querySelector(".app-layout")?.classList.remove("hidden");
    $("signInBtn")?.classList.add("hidden");
    $("signOutBtn")?.classList.remove("hidden");
    showPage("classmates");
    notify("Please complete your name, course, and section in your profile.");
    return;
  }
  $("authScreen")?.classList.add("hidden");
  $("registrationScreen")?.classList.remove("hidden");
  document.querySelector(".topbar")?.classList.add("hidden");
  document.querySelector(".app-layout")?.classList.add("hidden");

  $("registrationName").value =
    studentProfile?.name || currentUser?.displayName || "";

  $("registrationGoogleName").textContent =
    currentUser?.displayName || "Google account connected";

  $("registrationGoogleEmail").textContent =
    currentUser?.email || "";

  if (currentUser?.photoURL) {
    $("registrationPhoto").src = currentUser.photoURL;
    $("registrationPhoto").classList.remove("hidden");
  } else {
    $("registrationPhoto").classList.add("hidden");
  }
}

function showStudentApp() {
  $("authScreen")?.classList.add("hidden");
  $("registrationScreen")?.classList.add("hidden");
  document.querySelector(".topbar")?.classList.remove("hidden");
  document.querySelector(".app-layout")?.classList.remove("hidden");

  $("userName").textContent = `Welcome, ${getStudentName()}!`;
  $("signOutBtn")?.classList.remove("hidden");
  showPage("dashboard");
}

$("signInBtn")?.addEventListener("click", async () => {
  const button = $("signInBtn");
  button.disabled = true;
  button.innerHTML = '<span class="google-g">G</span> Connecting to Google...';

  try {
    await signInWithPopup(auth, googleProvider);
  } catch (error) {
    console.error("Sign-in error:", error);

    if (error.code === "auth/unauthorized-domain") {
      notify("This website address is not authorized in Firebase Authentication.");
    } else if (error.code === "auth/popup-closed-by-user") {
      notify("Google sign-in was cancelled.");
    } else {
      notify("Sign-in failed: " + error.message);
    }
  } finally {
    button.disabled = false;
    button.innerHTML = '<span class="google-g" aria-hidden="true">G</span> Continue with Google';
  }
});

$("signOutBtn")?.addEventListener("click", async () => {
  try {
    await signOut(auth);
    notify("You have signed out.");
  } catch (error) {
    console.error(error);
    notify("Could not sign out.");
  }
});

$("registrationSignOutBtn")?.addEventListener("click", async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error(error);
    notify("Could not sign out.");
  }
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;

  if (!user) {
    studentProfile = null;
    showWelcomeScreen();

    if ($("studentList")) {
      $("studentList").innerHTML =
        '<p class="muted">Sign in to view classmates.</p>';
    }

    if ($("chatMessages")) {
      $("chatMessages").innerHTML =
        '<p class="muted">Sign in to access the chat.</p>';
    }

    if (activeChatListener) {
      activeChatListener();
      activeChatListener = null;
    }

    if (activeQuizListener) {
      activeQuizListener();
      activeQuizListener = null;
    }

    clearInterval(quizTimerInterval);
    clearInterval(window.classCountdown);
    return;
  }

  // Do not show the dashboard until the student's profile is loaded
  // and the required registration fields have been completed.
  const profileLoaded = await loadMyProfile();

  if (!profileLoaded) {
    showRegistrationScreen();
    return;
  }

  const profileComplete =
    Boolean(studentProfile?.name && studentProfile?.course && studentProfile?.section);

  if (!profileComplete) {
    showRegistrationScreen();
    return;
  }

  showStudentApp();
  startDashboardListeners();
  setupChat();
});

/* =====================================
   STUDENT PROFILE + FIRST-TIME SETUP
===================================== */

async function loadMyProfile() {
  if (!currentUser) return false;

  try {
    const profileRef = doc(db, "students", currentUser.uid);
    const snapshot = await getDoc(profileRef);

    if (snapshot.exists()) {
      studentProfile = snapshot.data();

      $("studentName").value = studentProfile.name || "";
      $("studentCourse").value = studentProfile.course || "";
      $("studentSection").value = studentProfile.section || "";

    } else {
      studentProfile = {
        uid: currentUser.uid,
        name: currentUser.displayName || "",
        course: "",
        section: "",
        email: currentUser.email || "",
        photoURL: currentUser.photoURL || ""
      };
    }

    return true;

  } catch (error) {
    console.error("Profile loading error:", error);
    notify("Could not load your student profile. Check Firestore permissions.");
    return false;
  }
}

$("registrationForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser) {
    notify("Please sign in with Google first.");
    showWelcomeScreen();
    return;
  }

  const profile = {
    uid: currentUser.uid,
    name: $("registrationName").value.trim(),
    course: $("registrationCourse").value,
    section: $("registrationSection").value.trim(),
    email: currentUser.email || "",
    photoURL: currentUser.photoURL || "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  if (!profile.name || !profile.course || !profile.section) {
    notify("Please complete your name, course, and section.");
    return;
  }

  const button = $("completeRegistrationBtn");
  button.disabled = true;
  button.textContent = "Saving your profile...";

  try {
    await setDoc(doc(db, "students", currentUser.uid), profile, { merge: true });

    studentProfile = {
      ...profile,
      createdAt: new Date(),
      updatedAt: new Date()
    };

    $("studentName").value = profile.name;
    $("studentCourse").value = profile.course;
    $("studentSection").value = profile.section;

    showStudentApp();
    startDashboardListeners();
    setupChat();
    notify("Welcome to EngiNerdz! Your profile has been saved.");

  } catch (error) {
    console.error("Registration error:", error);
    notify("Could not save your profile. Check Firestore security rules.");
  } finally {
    button.disabled = false;
    button.textContent = "Complete Registration";
  }
});

// Existing profile editor in the Classmates page remains available.
$("profileForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser) {
    notify("Please sign in first.");
    return;
  }

  const profile = {
    uid: currentUser.uid,
    name: $("studentName").value.trim(),
    course: $("studentCourse").value,
    section: $("studentSection").value.trim(),
    email: currentUser.email || "",
    photoURL: currentUser.photoURL || "",
    updatedAt: serverTimestamp()
  };

  if (!profile.name || !profile.course || !profile.section) {
    notify("Please complete all required fields.");
    return;
  }

  try {
    await setDoc(doc(db, "students", currentUser.uid), profile, { merge: true });

    studentProfile = { ...studentProfile, ...profile, updatedAt: new Date() };
    $("userName").textContent = `Welcome, ${profile.name}!`;

    notify("Student profile updated!");
    await loadStudents();
    setupChat();

  } catch (error) {
    console.error(error);
    notify("Could not save your profile.");
  }
});

/* =====================================
   CLASSMATES DIRECTORY
===================================== */

async function loadStudents() {
  if (!currentUser || !studentProfile?.course || !studentProfile?.section) return;
  try {
    const snapshot = await getDocs(collection(db, "students"));
    const search = ($("studentSearch")?.value || "").toLowerCase().trim();
    const sameGroup = snapshot.docs.map(d => d.data()).filter(student =>
      String(student.course || "").trim().toLowerCase() === String(studentProfile.course).trim().toLowerCase() &&
      String(student.section || "").trim().toLowerCase() === String(studentProfile.section).trim().toLowerCase()
    );
    const students = sameGroup.filter(student =>
      `${student.name || ""} ${student.course || ""} ${student.section || ""}`.toLowerCase().includes(search)
    );
    if ($("classmateCount")) $("classmateCount").textContent = students.length;
    if ($("studentList")) {
      $("studentList").innerHTML = students.length ? students.map(student => `
        <div class="student-item"><div><h3>${escapeHTML(student.name || "Student")}</h3>
        <p>${escapeHTML(student.course || "")}</p><p>${escapeHTML(student.section || "")}</p></div>
        <span class="tag">MY CLASS</span></div>`).join("") : '<p class="muted">No classmates found in your course and section yet.</p>';
    }
  } catch (error) {
    console.error("Classmates loading error:", error);
    notify(`Could not load classmates: ${error.code || error.message}`);
  }
}

$("studentSearch")?.addEventListener("input", loadStudents);

/* =====================================
   CLASS SCHEDULE
===================================== */

$("scheduleForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser) {
    notify("Please sign in first.");
    return;
  }

  const start = $("classStart").value;
  const end = $("classEnd").value;

  if (!start || !end || start >= end) {
    notify("End time must be later than start time.");
    return;
  }

  const classData = {
    subject: $("classSubject").value.trim(),
    room: $("classRoom").value.trim(),
    day: $("classDay").value,
    start,
    end,
    uid: currentUser.uid,
    createdAt: serverTimestamp()
  };

  if (!classData.subject || !classData.room || !classData.day) {
    notify("Please complete all class details.");
    return;
  }

  try {
    await addDoc(collection(db, "students", currentUser.uid, "schedule"), classData);

    $("scheduleForm").reset();

    notify("Class added to your schedule!");

    await loadSchedule();

  } catch (error) {
    console.error(error);
    notify(`Could not add class: ${error.code || error.message}`);
  }
});

async function loadSchedule() {
  if (!currentUser) return;

  try {
    const snapshot = await getDocs(
      collection(db, "students", currentUser.uid, "schedule")
    );

    const classes = snapshot.docs.map((item) => ({
      id: item.id,
      ...item.data()
    }));

    classes.sort((a, b) =>
      (a.day || "").localeCompare(b.day || "") ||
      (a.start || "").localeCompare(b.start || "")
    );

    $("subjectCount").textContent = classes.length;

    $("scheduleList").innerHTML = classes.length
      ? classes.map((item) => `
        <div class="schedule-item">
          <div>
            <h3>${escapeHTML(item.subject || "")}</h3>
            <p>${escapeHTML(item.day || "")} · ${escapeHTML(item.room || "")}</p>
          </div>
          <div>
            <span class="time">
              ${escapeHTML(item.start || "")} - ${escapeHTML(item.end || "")}
            </span>
            <button class="text-button delete-class"
              data-id="${escapeHTML(item.id)}">Delete</button>
          </div>
        </div>
      `).join("")
      : '<p class="muted">Your classes will appear here.</p>';

    updateNextClass(classes);

  } catch (error) {
    console.error("Schedule loading error:", error);
    if ($("scheduleList")) $("scheduleList").innerHTML = `<p class="error-text">Could not load schedule: ${escapeHTML(error.code || error.message)}</p>`;
    notify(`Could not load schedule: ${error.code || error.message}`);
  }
}

$("scheduleList")?.addEventListener("click", async (event) => {
  const button = event.target.closest(".delete-class");

  if (!button || !currentUser) return;

  try {
    await deleteDoc(
      doc(db, "students", currentUser.uid, "schedule", button.dataset.id)
    );

    notify("Class deleted.");
    await loadSchedule();

  } catch (error) {
    console.error(error);
    notify("Could not delete class.");
  }
});

function updateNextClass(classes) {
  const dayNames = [
    "Sunday", "Monday", "Tuesday", "Wednesday",
    "Thursday", "Friday", "Saturday"
  ];

  const now = new Date();
  let next = null;

  for (let offset = 0; offset < 8; offset++) {
    const date = new Date(now);
    date.setDate(now.getDate() + offset);

    const day = dayNames[date.getDay()];

    const dayClasses = classes
      .filter((item) => item.day === day)
      .sort((a, b) =>
        (a.start || "").localeCompare(b.start || "")
      );

    for (const item of dayClasses) {
      if (!item.start) continue;

      const [hour, minute] = item.start.split(":").map(Number);

      const classDate = new Date(date);
      classDate.setHours(hour, minute, 0, 0);

      if (classDate > now) {
        next = { ...item, date: classDate };
        break;
      }
    }

    if (next) break;
  }

  if (!next) {
    $("nextClassName").textContent = "No upcoming class";
    $("nextClassDetails").textContent =
      "Add your classes in My Schedule.";
    $("countdown").textContent = "--:--:--";

    clearInterval(window.classCountdown);
    return;
  }

  $("nextClassName").textContent = next.subject;

  $("nextClassDetails").textContent =
    `${next.day} · ${next.start} · ${next.room}`;

  clearInterval(window.classCountdown);

  function tick() {
    const remaining = next.date - new Date();

    if (remaining <= 0) {
      $("countdown").textContent = "Starting now!";
      clearInterval(window.classCountdown);
      loadSchedule();
      return;
    }

    const hours = Math.floor(remaining / 3600000);
    const minutes = Math.floor((remaining % 3600000) / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);

    $("countdown").textContent =
      `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  tick();

  window.classCountdown = setInterval(tick, 1000);
}

/* =====================================
   ANNOUNCEMENTS
===================================== */

$("announcementForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser) {
    notify("Please sign in first.");
    return;
  }

  const title = $("announcementTitle").value.trim();
  const body = $("announcementBody").value.trim();

  if (!title || !body) {
    notify("Please complete the announcement.");
    return;
  }

  try {
    await addDoc(collection(db, "announcements"), {
      title,
      body,
      author: getStudentName(),
      uid: currentUser.uid,
      createdAt: serverTimestamp()
    });

    $("announcementForm").reset();

    notify("Announcement posted!");

    await loadAnnouncements();

  } catch (error) {
    console.error(error);
    notify("Could not post announcement.");
  }
});

async function loadAnnouncements() {
  try {
    const snapshot = await getDocs(
      query(
        collection(db, "announcements"),
        orderBy("createdAt", "desc"),
        limit(30)
      )
    );

    const announcements = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));

    const html = announcements.length
      ? announcements.map((item) => `
        <article class="announcement-item">
          <h3>${escapeHTML(item.title || "")}</h3>
          <p>${escapeHTML(item.body || "")}</p>
          <p>Posted by ${escapeHTML(item.author || "Student")}</p>
          ${item.uid === currentUser?.uid ? `<button class="text-button delete-announcement" data-id="${escapeHTML(item.id)}" type="button">Delete announcement</button>` : ""}
        </article>
      `).join("")
      : '<p class="muted">No announcements available.</p>';

    $("announcementList").innerHTML = html;

    $("dashboardAnnouncements").innerHTML =
      announcements.slice(0, 3).map((item) => `
        <article class="announcement-item">
          <h3>${escapeHTML(item.title || "")}</h3>
          <p>${escapeHTML(item.body || "")}</p>
        </article>
      `).join("") || '<p class="muted">No announcements yet.</p>';

  } catch (error) {
    console.error(error);
  }
}


$("announcementList")?.addEventListener("click", async (event) => {
  const button = event.target.closest(".delete-announcement");
  if (!button || !currentUser) return;
  if (!confirm("Delete this announcement permanently?")) return;
  try {
    const announcementRef = doc(db, "announcements", button.dataset.id);
    const existing = await getDoc(announcementRef);
    if (!existing.exists() || existing.data().uid !== currentUser.uid) {
      notify("You can only delete announcements you posted."); return;
    }
    await deleteDoc(announcementRef);
    notify("Announcement deleted.");
    await loadAnnouncements();
  } catch (error) {
    console.error("Announcement deletion error:", error);
    notify(`Could not delete announcement: ${error.code || error.message}`);
  }
});

/* =====================================
   QUIZ QUESTIONS
===================================== */

const questionBank = {
  "Engineering Fundamentals": [
    {
      question: "What is the main purpose of engineering?",
      options: [
        "To solve practical problems",
        "To memorize formulas only",
        "To avoid technology",
        "To create theories only"
      ],
      answer: 0
    },
    {
      question: "Which unit measures force?",
      options: ["Watt", "Newton", "Joule", "Pascal"],
      answer: 1
    },
    {
      question: "What does CAD stand for?",
      options: [
        "Computer-Aided Design",
        "Central Analysis Data",
        "Computer Automatic Device",
        "Calculated Applied Design"
      ],
      answer: 0
    },
    {
      question: "Which is an example of a simple machine?",
      options: ["Lever", "Computer", "Battery", "Sensor"],
      answer: 0
    },
    {
      question: "What is a prototype?",
      options: [
        "A first model used for testing",
        "A finished product only",
        "A mathematical formula",
        "A type of computer virus"
      ],
      answer: 0
    }
  ],

  "Mathematics": [
    {
      question: "What is 12 × 8?",
      options: ["86", "92", "96", "108"],
      answer: 2
    },
    {
      question: "What is the derivative of x²?",
      options: ["x", "2x", "x³", "2"],
      answer: 1
    },
    {
      question: "What is the value of π approximately?",
      options: ["2.14", "3.14", "4.14", "5.14"],
      answer: 1
    },
    {
      question: "What is 25% of 200?",
      options: ["25", "40", "50", "75"],
      answer: 2
    },
    {
      question: "What is the square root of 144?",
      options: ["10", "11", "12", "14"],
      answer: 2
    }
  ],

  "Engineering Safety": [
    {
      question: "What should you wear when working in a laboratory?",
      options: [
        "Appropriate PPE",
        "Slippers",
        "Loose accessories",
        "No protective equipment"
      ],
      answer: 0
    },
    {
      question: "What should you do before operating equipment?",
      options: [
        "Check its condition and safety",
        "Immediately turn it on",
        "Ignore the instructions",
        "Remove its safety guard"
      ],
      answer: 0
    },
    {
      question: "What does PPE mean?",
      options: [
        "Personal Protective Equipment",
        "Personal Power Engine",
        "Primary Protection Energy",
        "Professional Project Evaluation"
      ],
      answer: 0
    },
    {
      question: "What should you do if equipment is damaged?",
      options: [
        "Report it and stop using it",
        "Continue working",
        "Hide the damage",
        "Ask another student to use it"
      ],
      answer: 0
    },
    {
      question: "Why are safety signs important?",
      options: [
        "They communicate hazards and precautions",
        "They decorate the workplace",
        "They replace training",
        "They increase machine speed"
      ],
      answer: 0
    }
  ],

  "Physics": [
    {
      question: "What is the SI unit of energy?",
      options: ["Newton", "Joule", "Watt", "Ampere"],
      answer: 1
    },
    {
      question: "What is the formula for speed?",
      options: [
        "Distance ÷ Time",
        "Mass × Acceleration",
        "Force ÷ Area",
        "Work × Time"
      ],
      answer: 0
    },
    {
      question: "Which force pulls objects toward Earth?",
      options: ["Friction", "Magnetism", "Gravity", "Tension"],
      answer: 2
    },
    {
      question: "What is the SI unit of power?",
      options: ["Joule", "Watt", "Newton", "Volt"],
      answer: 1
    },
    {
      question: "What happens to resistance if voltage increases while current stays constant?",
      options: [
        "Resistance increases",
        "Resistance decreases",
        "Resistance becomes zero",
        "Nothing can be determined"
      ],
      answer: 0
    }
  ],

  "Programming": [
    {
      question: "Which symbol is commonly used for assignment in JavaScript?",
      options: ["=", "==", "===", "!="],
      answer: 0
    },
    {
      question: "Which keyword declares a variable in JavaScript?",
      options: ["var", "print", "input", "display"],
      answer: 0
    },
    {
      question: "What does HTML stand for?",
      options: [
        "HyperText Markup Language",
        "High Transfer Machine Language",
        "Hyper Tool Making Logic",
        "Home Text Management Language"
      ],
      answer: 0
    },
    {
      question: "Which data type represents true or false?",
      options: ["String", "Boolean", "Integer", "Array"],
      answer: 1
    },
    {
      question: "Which function displays output in the browser console?",
      options: [
        "console.log()",
        "input()",
        "read()",
        "scan()"
      ],
      answer: 0
    }
  ]
};

/* =====================================
   QUIZ MODE SELECTION + MULTIPLAYER BATTLES
===================================== */

let activeBattleCode = null;
let activeBattleRoom = null;
let battleClockInterval = null;
let battleRenderedQuestion = -1;
let battleResultSaved = false;
let battleSaveInProgress = false;
let battleLocalAnswers = {};
let battleServerTimeOffset = 0;

// Firebase provides the server/client clock difference so all players use
// the same reference time for the countdown.
onValue(ref(realtimeDB, ".info/serverTimeOffset"), (snapshot) => {
  battleServerTimeOffset = Number(snapshot.val()) || 0;
});

function battleNow() {
  return Date.now() + battleServerTimeOffset;
}

const BATTLE_SECONDS_PER_QUESTION = 15;
const BATTLE_START_DELAY_MS = 5000;
const MAX_TEAM_PLAYERS = 8;

// Select a mode first, then a subject. Battle modes show Create/Join choices.
document.querySelectorAll("[data-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    selectedMode = button.dataset.mode;

    document.querySelectorAll("[data-mode]").forEach((item) => {
      item.classList.toggle("selected", item === button);
    });

    const descriptions = {
      solo: "Individual practice: answer questions at your own pace.",
      pvp: "PvP: create a room or join an opponent using a room code.",
      team: "Team Battle: create a room or join teammates using a room code."
    };

    $("selectedMode").textContent = descriptions[selectedMode];
    $("quizPanel").classList.add("hidden");
    selectedSubject = "";
    document.querySelectorAll("[data-subject]").forEach((item) => item.classList.remove("selected"));
  });
});

document.querySelectorAll("[data-subject]").forEach((button) => {
  button.addEventListener("click", () => {
    selectedSubject = button.dataset.subject;
    document.querySelectorAll("[data-subject]").forEach((item) => {
      item.classList.toggle("selected", item === button);
    });

    if (selectedMode === "solo") {
      startSoloQuiz(selectedSubject);
    } else {
      showBattleSetup();
    }
  });
});

function showBattleSetup() {
  if (!currentUser) {
    notify("Please sign in before starting a battle.");
    return;
  }
  if (!studentProfile?.section) {
    notify("Complete your student profile before joining a battle.");
    showPage("classmates");
    return;
  }

  $("quizPanel").classList.remove("hidden");
  $("quizTitle").textContent = `${selectedMode === "pvp" ? "Individual PvP" : "Team Battle"} · ${selectedSubject}`;
  $("quizTimer").textContent = "15 seconds per question";
  $("quizResult").innerHTML = "";
  $("quizContent").innerHTML = `
    <div class="battle-intro">
      <h2>${selectedMode === "pvp" ? "Challenge a fellow engineer" : "Bring your team together"}</h2>
      <p class="muted">Everyone receives the same question at the same time. Each question has a 15-second countdown.</p>
      <div class="battle-actions">
        <button id="createBattleBtn" class="btn btn-primary">Create Battle Room</button>
        <button id="joinBattleBtn" class="btn btn-outline battle-secondary">Join with Room Code</button>
      </div>
      <p class="muted small">${selectedMode === "pvp" ? "PvP supports 2 players." : "Team Battle supports up to 8 players, split between Team A and Team B."}</p>
    </div>
  `;
  $("createBattleBtn").addEventListener("click", createBattleRoom);
  $("joinBattleBtn").addEventListener("click", joinBattleRoom);
  $("quizPanel").scrollIntoView({ behavior: "smooth" });
}

/* =====================================
   SOLO QUIZ
===================================== */

function startSoloQuiz(subject) {
  quizQuestions = questionBank[subject] || [];
  if (!quizQuestions.length) {
    notify("No questions available for this subject.");
    return;
  }

  stopBattleClock();
  clearInterval(quizTimerInterval);
  currentQuestion = 0;
  quizScore = 0;
  quizStartedAt = Date.now();

  $("quizPanel").classList.remove("hidden");
  $("quizTitle").textContent = subject;
  $("quizResult").innerHTML = "";
  renderQuestion();

  quizTimerInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - quizStartedAt) / 1000);
    const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0");
    const seconds = String(elapsed % 60).padStart(2, "0");
    $("quizTimer").textContent = `Timer: ${minutes}:${seconds}`;
  }, 1000);

  $("quizPanel").scrollIntoView({ behavior: "smooth" });
}

function renderQuestion() {
  const item = quizQuestions[currentQuestion];
  if (!item) return;

  $("quizContent").innerHTML = `
    <p class="muted">Question ${currentQuestion + 1} of ${quizQuestions.length}</p>
    <div class="quiz-question">${escapeHTML(item.question)}</div>
    <div id="quizOptions">
      ${item.options.map((option, index) => `
        <button class="quiz-option" data-answer="${index}">
          ${String.fromCharCode(65 + index)}. ${escapeHTML(option)}
        </button>
      `).join("")}
    </div>
  `;
  $("quizOptions").addEventListener("click", handleAnswer, { once: true });
}

function handleAnswer(event) {
  const button = event.target.closest("[data-answer]");
  if (!button) return;

  const answer = Number(button.dataset.answer);
  const correct = quizQuestions[currentQuestion].answer;

  document.querySelectorAll(".quiz-option").forEach((option) => {
    option.disabled = true;
    if (Number(option.dataset.answer) === correct) option.classList.add("correct");
  });

  if (answer === correct) quizScore++;
  else button.classList.add("wrong");

  currentQuestion++;
  setTimeout(() => {
    if (currentQuestion < quizQuestions.length) renderQuestion();
    else finishQuiz();
  }, 700);
}

async function finishQuiz() {
  clearInterval(quizTimerInterval);
  const total = quizQuestions.length;
  const percentage = Math.round((quizScore / total) * 100);

  $("quizContent").innerHTML = "";
  $("quizResult").innerHTML = `
    <h2>Quiz Completed!</h2>
    <h1>${quizScore} / ${total}</h1>
    <p>You scored ${percentage}%.</p>
    <button id="retryQuiz" class="btn btn-primary">Try Again</button>
  `;
  $("retryQuiz").addEventListener("click", () => startSoloQuiz(selectedSubject));

  if (!currentUser) {
    notify("Sign in to save your score.");
    return;
  }

  try {
    await addDoc(collection(db, "scores"), {
      uid: currentUser.uid,
      name: getStudentName(),
      course: studentProfile?.course || "",
      section: getSection(),
      subject: selectedSubject,
      score: quizScore,
      total,
      percentage,
      mode: "solo",
      createdAt: serverTimestamp()
    });
    $("myPoints").textContent = Number($("myPoints").textContent || 0) + quizScore;
    loadLeaderboard();
  } catch (error) {
    console.error("Score saving failed:", error);
    notify("Your quiz ended, but the score could not be saved.");
  }
}

/* =====================================
   BATTLE ROOM CREATION / JOINING
===================================== */

function makeRoomCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function publicQuestionsForRoom(subject) {
  // The answer key is deliberately not written into the Realtime Database.
  return (questionBank[subject] || []).map((item) => ({
    question: item.question,
    options: item.options
  }));
}

async function createBattleRoom() {
  if (!currentUser || !selectedSubject || !["pvp", "team"].includes(selectedMode)) return;

  const bank = questionBank[selectedSubject] || [];
  if (!bank.length) {
    notify("There are no questions for this subject yet.");
    return;
  }

  try {
    let roomCode = makeRoomCode();
    let roomRef = ref(realtimeDB, `rooms/${roomCode}`);
    let existing = await get(roomRef);
    while (existing.exists()) {
      roomCode = makeRoomCode();
      roomRef = ref(realtimeDB, `rooms/${roomCode}`);
      existing = await get(roomRef);
    }

    await set(roomRef, {
      code: roomCode,
      host: currentUser.uid,
      hostName: getStudentName(),
      mode: selectedMode,
      subject: selectedSubject,
      status: "waiting",
      players: {
        [currentUser.uid]: {
          name: getStudentName(),
          section: getSection(),
          team: selectedMode === "team" ? "Team A" : "Player 1",
          joinedAt: Date.now()
        }
      },
      createdAt: Date.now()
    });

    activeBattleCode = roomCode;
    battleLocalAnswers = {};
    battleRenderedQuestion = -1;
    battleResultSaved = false;
    renderBattleLobby(roomCode, true);
    listenToBattleRoom(roomCode);
    $("quizPanel").scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    console.error("Create battle error:", error);
    notify("Could not create the battle room. Check Realtime Database rules.");
  }
}

async function joinBattleRoom() {
  if (!currentUser) {
    notify("Please sign in first.");
    return;
  }

  const entered = prompt("Enter the battle room code:");
  if (!entered) return;
  const code = entered.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    notify("Please enter the 6-character room code.");
    return;
  }

  try {
    const roomRef = ref(realtimeDB, `rooms/${code}`);
    const snapshot = await get(roomRef);
    if (!snapshot.exists()) {
      notify("Room not found. Check the code with the host.");
      return;
    }

    const room = snapshot.val();
    if (room.status !== "waiting" || room.game?.status === "playing") {
      notify("This battle has already started or finished.");
      return;
    }
    if (room.subject !== selectedSubject || room.mode !== selectedMode) {
      notify(`This room is for ${room.subject} (${room.mode}). Select the same mode and subject first.`);
      return;
    }
    if (room.players?.[currentUser.uid]) {
      activeBattleCode = code;
      battleLocalAnswers = room.answers?.[currentUser.uid] || {};
      battleResultSaved = false;
      renderBattleLobby(code, room.host === currentUser.uid);
      listenToBattleRoom(code);
      return;
    }

    const players = Object.values(room.players || {});
    const maxPlayers = room.mode === "pvp" ? 2 : MAX_TEAM_PLAYERS;
    if (players.length >= maxPlayers) {
      notify("This room is already full.");
      return;
    }

    let team = "Player 2";
    if (room.mode === "team") {
      const teamACount = players.filter((player) => player.team === "Team A").length;
      const teamBCount = players.filter((player) => player.team === "Team B").length;
      team = teamACount <= teamBCount ? "Team A" : "Team B";
    }

    await set(ref(realtimeDB, `rooms/${code}/players/${currentUser.uid}`), {
      name: getStudentName(),
      section: getSection(),
      team,
      joinedAt: Date.now()
    });

    activeBattleCode = code;
    battleLocalAnswers = {};
    battleRenderedQuestion = -1;
    battleResultSaved = false;
    renderBattleLobby(code, false);
    listenToBattleRoom(code);
    notify("You joined the battle room!");
  } catch (error) {
    console.error("Join battle error:", error);
    notify("Could not join. Check the room code and Realtime Database rules.");
  }
}

function renderBattleLobby(code, isHost) {
  stopBattleClock();
  $("quizPanel").classList.remove("hidden");
  $("quizTitle").textContent = `${selectedMode === "team" ? "Team Battle" : "PvP Battle"} · ${selectedSubject}`;
  $("quizTimer").textContent = "Waiting for players";
  $("quizResult").innerHTML = "";
  $("quizContent").innerHTML = `
    <div class="battle-lobby">
      <p class="eyebrow">BATTLE ROOM</p>
      <h2 id="battleRoomHeading">Room ${escapeHTML(code)}</h2>
      <p>Share this code with your opponent or teammates:</p>
      <div class="battle-code">${escapeHTML(code)}</div>
      <div class="battle-actions">
        <button id="copyRoomCode" class="btn btn-primary">Copy Room Code</button>
        ${isHost ? '<button id="startBattleBtn" class="btn btn-primary">Start Battle</button>' : ''}
        <button id="leaveBattleBtn" class="btn btn-outline battle-secondary">Back to Quiz Modes</button>
      </div>
      <p class="muted small" id="battleLobbyMessage">Waiting for players to join...</p>
      <div class="battle-player-columns">
        <section><h3>${selectedMode === "team" ? "Team A" : "Players"}</h3><div id="teamAPlayers"></div></section>
        ${selectedMode === "team" ? '<section><h3>Team B</h3><div id="teamBPlayers"></div></section>' : ''}
      </div>
    </div>
  `;

  $("copyRoomCode").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code);
      notify("Room code copied!");
    } catch {
      notify(`Room code: ${code}`);
    }
  });
  $("startBattleBtn")?.addEventListener("click", startBattle);
  $("leaveBattleBtn").addEventListener("click", () => {
    stopBattleClock();
    if (activeQuizListener) activeQuizListener();
    activeQuizListener = null;
    activeBattleCode = null;
    activeBattleRoom = null;
    $("quizPanel").classList.add("hidden");
    notify("You left the room view. Your room remains available to its players.");
  });
}

async function startBattle() {
  if (!activeBattleCode || !currentUser) return;
  if (activeBattleRoom?.host !== currentUser.uid) {
    notify("Only the room host can start the battle.");
    return;
  }

  const players = Object.keys(activeBattleRoom.players || {});
  const minimumPlayers = 2;
  if (players.length < minimumPlayers) {
    notify("At least 2 players must join before the battle can start.");
    return;
  }

  const questions = publicQuestionsForRoom(activeBattleRoom.subject);
  if (!questions.length) {
    notify("No questions are available for this subject.");
    return;
  }

  try {
    await set(ref(realtimeDB, `rooms/${activeBattleCode}/game`), {
      status: "playing",
      startedAt: battleNow() + BATTLE_START_DELAY_MS,
      secondsPerQuestion: BATTLE_SECONDS_PER_QUESTION,
      questionCount: questions.length,
      questions
    });
    notify("Battle starting! Get ready...");
  } catch (error) {
    console.error("Start battle error:", error);
    notify("Could not start the battle. Check Realtime Database rules.");
  }
}

/* =====================================
   REAL-TIME BATTLE GAMEPLAY
===================================== */

function listenToBattleRoom(code) {
  if (activeQuizListener) activeQuizListener();

  activeQuizListener = onValue(ref(realtimeDB, `rooms/${code}`), (snapshot) => {
    if (!snapshot.exists()) {
      notify("The battle room no longer exists.");
      stopBattleClock();
      return;
    }
    activeBattleRoom = snapshot.val();
    updateBattlePlayers();

    if (activeBattleRoom.game?.status === "playing") {
      if (battleRenderedQuestion === -1) {
        battleLocalAnswers = activeBattleRoom.answers?.[currentUser.uid] || {};
        battleResultSaved = false;
        battleRenderedQuestion = -2;
        renderBattleGame();
        startBattleClock();
      } else {
        renderBattleGame();
      }
    } else if (activeBattleRoom.game?.status === "finished") {
      showBattleResults();
    }
  }, (error) => {
    console.error("Battle listener error:", error);
    notify("Could not receive battle updates. Check database permissions.");
  });
}

function updateBattlePlayers() {
  if (!activeBattleRoom) return;
  const players = Object.values(activeBattleRoom.players || {});
  const teamA = players.filter((player) => player.team === "Team A" || player.team?.startsWith("Player"));
  const teamB = players.filter((player) => player.team === "Team B");
  const render = (list) => list.map((player) => `<p class="battle-player">👤 ${escapeHTML(player.name || "Student")}</p>`).join("") || '<p class="muted">Waiting for players...</p>';

  if ($("teamAPlayers")) $("teamAPlayers").innerHTML = render(teamA);
  if ($("teamBPlayers")) $("teamBPlayers").innerHTML = render(teamB);

  const host = activeBattleRoom.host === currentUser?.uid;
  const count = players.length;
  const message = activeBattleRoom.status === "waiting"
    ? `${count} player(s) joined. ${host ? (count >= 2 ? "You can start the battle!" : "Waiting for at least one more player...") : "Waiting for the host to start..."}`
    : "Battle in progress";
  if ($("battleLobbyMessage")) $("battleLobbyMessage").textContent = message;
  if ($("startBattleBtn")) $("startBattleBtn").disabled = count < 2;
}

function startBattleClock() {
  stopBattleClock();
  battleClockInterval = setInterval(renderBattleGame, 200);
}

function stopBattleClock() {
  if (battleClockInterval) clearInterval(battleClockInterval);
  battleClockInterval = null;
}

function renderBattleGame() {
  const game = activeBattleRoom?.game;
  if (!game || game.status !== "playing") return;

  const now = battleNow();
  const remainingToStart = game.startedAt - now;
  if (remainingToStart > 0) {
    $("quizTimer").textContent = `Starting in ${Math.ceil(remainingToStart / 1000)}...`;
    if (battleRenderedQuestion !== -2 || !$("battleStartCountdown")) {
      battleRenderedQuestion = -2;
      $("quizContent").innerHTML = `
        <div class="battle-countdown"><p class="eyebrow">GET READY</p><h2>Battle begins in</h2><strong id="battleStartCountdown">5</strong><p>Everyone starts together!</p></div>
      `;
    }
    const countdown = $("battleStartCountdown");
    if (countdown) countdown.textContent = String(Math.ceil(remainingToStart / 1000));
    return;
  }

  const durationMs = (game.secondsPerQuestion || BATTLE_SECONDS_PER_QUESTION) * 1000;
  const elapsed = now - game.startedAt;
  const questionIndex = Math.floor(elapsed / durationMs);
  const total = game.questionCount || game.questions.length;

  if (questionIndex >= total) {
    stopBattleClock();
    if (battleResultSaved) showBattleResults();
    else finishBattleForCurrentPlayer();
    return;
  }

  const questionRemaining = Math.max(0, durationMs - (elapsed % durationMs));
  $("quizTimer").textContent = `Time left: ${Math.ceil(questionRemaining / 1000)}s`;

  if (battleRenderedQuestion !== questionIndex) {
    battleRenderedQuestion = questionIndex;
    renderBattleQuestion(questionIndex, questionRemaining);
  } else {
    const timer = $("battleQuestionTimer");
    if (timer) timer.textContent = `${Math.ceil(questionRemaining / 1000)}s`;
  }
}

function renderBattleQuestion(index, remainingMs) {
  const game = activeBattleRoom.game;
  const question = game.questions[index];
  if (!question) return;

  const alreadyAnswered = Boolean(battleLocalAnswers[index] ?? activeBattleRoom.answers?.[currentUser.uid]?.[index]);
  $("quizContent").innerHTML = `
    <div class="battle-status-row">
      <span class="tag">QUESTION ${index + 1} / ${game.questionCount}</span>
      <span id="battleQuestionTimer" class="battle-question-timer">${Math.ceil(remainingMs / 1000)}s</span>
    </div>
    <div class="battle-progress"><span style="width:${((index + 1) / game.questionCount) * 100}%"></span></div>
    <div class="quiz-question">${escapeHTML(question.question)}</div>
    <div id="battleOptions">
      ${question.options.map((option, optionIndex) => `
        <button class="quiz-option battle-option" data-battle-answer="${optionIndex}" ${alreadyAnswered ? "disabled" : ""}>
          ${String.fromCharCode(65 + optionIndex)}. ${escapeHTML(option)}
        </button>
      `).join("")}
    </div>
    <p id="battleAnswerStatus" class="muted">${alreadyAnswered ? "Answer submitted. Waiting for the next question..." : "Choose your answer before the 15-second timer ends."}</p>
  `;

  $("battleOptions").addEventListener("click", submitBattleAnswer);
}

async function submitBattleAnswer(event) {
  const button = event.target.closest("[data-battle-answer]");
  if (!button || !activeBattleCode || !activeBattleRoom?.game) return;

  const game = activeBattleRoom.game;
  const index = Math.floor((battleNow() - game.startedAt) / ((game.secondsPerQuestion || BATTLE_SECONDS_PER_QUESTION) * 1000));
  if (index < 0 || index >= game.questionCount) return;
  if (battleLocalAnswers[index] !== undefined || activeBattleRoom.answers?.[currentUser.uid]?.[index] !== undefined) return;

  const choice = Number(button.dataset.battleAnswer);
  const deadline = game.startedAt + (index + 1) * (game.secondsPerQuestion || BATTLE_SECONDS_PER_QUESTION) * 1000;
  if (battleNow() >= deadline) {
    notify("Time is up for this question.");
    return;
  }

  document.querySelectorAll(".battle-option").forEach((option) => option.disabled = true);
  $("battleAnswerStatus").textContent = "Answer submitted! Wait for the next question.";
  battleLocalAnswers[index] = choice;

  try {
    await set(ref(realtimeDB, `rooms/${activeBattleCode}/answers/${currentUser.uid}/${index}`), {
      choice,
      submittedAt: Date.now()
    });
  } catch (error) {
    console.error("Answer submission error:", error);
    delete battleLocalAnswers[index];
    notify("Your answer could not be saved. Check database rules.");
    renderBattleQuestion(index, 0);
  }
}

async function finishBattleForCurrentPlayer() {
  if (battleResultSaved || battleSaveInProgress || !activeBattleCode || !activeBattleRoom?.game || !currentUser) return;
  battleSaveInProgress = true;

  const roomCode = activeBattleCode;
  const game = activeBattleRoom.game;
  const answerMap = {
    ...(activeBattleRoom.answers?.[currentUser.uid] || {}),
    ...battleLocalAnswers
  };
  const bank = questionBank[activeBattleRoom.subject] || [];
  let score = 0;
  bank.forEach((question, index) => {
    const submitted = answerMap[index];
    const choice = typeof submitted === "object" && submitted !== null ? submitted.choice : submitted;
    if (choice !== undefined && Number(choice) === question.answer) score++;
  });

  const total = game.questionCount || bank.length;
  const percentage = Math.round((score / Math.max(total, 1)) * 100);
  const result = {
    uid: currentUser.uid,
    name: getStudentName(),
    team: activeBattleRoom.players?.[currentUser.uid]?.team || "Player",
    score,
    total,
    percentage,
    completedAt: Date.now()
  };

  try {
    // Stage 1: save this player's result to the battle room.
    try {
      await set(ref(realtimeDB, `rooms/${roomCode}/results/${currentUser.uid}`), result);
    } catch (error) {
      console.error("Battle Realtime Database result write failed:", error);
      throw new Error(`Realtime Database result write failed (${error.code || error.message})`);
    }

    // Stage 2: use a deterministic document ID so retrying cannot create duplicate scores.
    try {
      const battleScoreRef = doc(db, "scores", `battle_${roomCode}_${currentUser.uid}`);
      const existingBattleScore = await getDoc(battleScoreRef);
      if (!existingBattleScore.exists()) await setDoc(battleScoreRef, {
        uid: currentUser.uid,
        name: getStudentName(),
        course: studentProfile?.course || "",
        section: getSection(),
        subject: activeBattleRoom.subject,
        score,
        total,
        percentage,
        mode: activeBattleRoom.mode,
        roomCode,
        resultType: "battle",
        createdAt: serverTimestamp()
      });
    } catch (error) {
      console.error("Battle Firestore score write failed:", error);
      throw new Error(`Firestore score write failed (${error.code || error.message})`);
    }

    battleResultSaved = true;
    loadLeaderboard();
    notify("Battle result saved successfully!");
  } catch (error) {
    battleResultSaved = false;
    console.error("Battle result saving error:", error);
    notify(`Battle finished, but saving failed: ${error.message}`);
  } finally {
    battleSaveInProgress = false;
    showBattleResults();
  }
}

function showBattleResults() {
  stopBattleClock();
  const results = activeBattleRoom?.results || {};
  const players = activeBattleRoom?.players || {};
  const entries = Object.values(results).sort((a, b) => (b.score || 0) - (a.score || 0));

  let summary = "Waiting for other players to finish...";
  if (entries.length >= Object.keys(players).length && entries.length > 0) {
    if (activeBattleRoom.mode === "team") {
      const teamA = entries.filter((item) => item.team === "Team A").reduce((sum, item) => sum + item.score, 0);
      const teamB = entries.filter((item) => item.team === "Team B").reduce((sum, item) => sum + item.score, 0);
      summary = teamA === teamB ? `It's a tie! Team A ${teamA} · Team B ${teamB}` : `${teamA > teamB ? "Team A" : "Team B"} wins! (${teamA} – ${teamB})`;
    } else {
      summary = entries[0].name ? `${entries[0].name} wins!` : "Battle complete!";
    }
  }

  $("quizTimer").textContent = "Battle completed";
  $("quizContent").innerHTML = `
    <div class="battle-results">
      <p class="eyebrow">FINAL RESULTS</p>
      <h2>Battle Completed!</h2>
      <h3>${escapeHTML(summary)}</h3>
      <div class="battle-result-list">
        ${entries.map((item, index) => `
          <div class="leaderboard-item">
            <span class="leaderboard-rank">#${index + 1}</span>
            <strong>${escapeHTML(item.name || "Student")} · ${escapeHTML(item.team || "Player")}</strong>
            <span class="leaderboard-score">${item.score}/${item.total}</span>
          </div>
        `).join("") || '<p class="muted">Scores will appear as players finish.</p>'}
      </div>
      <button id="backToBattleModes" class="btn btn-primary">Back to Quiz Arena</button>
    </div>
  `;
  $("backToBattleModes").addEventListener("click", () => {
    stopBattleClock();
    if (activeQuizListener) activeQuizListener();
    activeQuizListener = null;
    activeBattleCode = null;
    activeBattleRoom = null;
    $("quizPanel").classList.add("hidden");
  });
}

/* =====================================
   LEADERBOARD
===================================== */

async function loadLeaderboard() {
  try {
    const snapshot = await getDocs(
      query(
        collection(db, "scores"),
        orderBy("percentage", "desc"),
        limit(50)
      )
    );

    const scores = snapshot.docs.map((item) => item.data());

    const bestScores = new Map();

    scores.forEach((score) => {
      const existing = bestScores.get(score.uid);

      if (
        !existing ||
        Number(score.percentage) > Number(existing.percentage)
      ) {
        bestScores.set(score.uid, score);
      }
    });

    const sorted = [...bestScores.values()]
      .sort((a, b) => b.percentage - a.percentage);

    $("leaderboardList").innerHTML = sorted.length
      ? sorted.map((student, index) => `
        <div class="leaderboard-item">

          <span class="leaderboard-rank">
            #${index + 1}
          </span>

          <div style="flex:1">

            <strong>
              ${escapeHTML(student.name || "Student")}
            </strong>

            <p class="muted">
              ${escapeHTML(student.course || "")}
              · ${escapeHTML(student.section || "")}
            </p>

          </div>

          <span class="leaderboard-score">
            ${Number(student.percentage) || 0}%
          </span>

        </div>
      `).join("")
      : '<p class="muted">No scores yet. Take a quiz to get started!</p>';

  } catch (error) {
    console.error(error);
  }
}

/* =====================================
   REAL-TIME GROUP CHAT
===================================== */

function getChatPath(roomType) {
  if (roomType === "engineering") return "chats/engineering";
  if (!studentProfile?.course || !studentProfile?.section) return null;
  return `chats/sections/${getSectionChatKey()}`;
}

function setupChat() {
  if (!currentUser || !$("chatRoom") || !$("chatMessages")) return;
  if (activeChatListener) { activeChatListener(); activeChatListener = null; }
  const roomType = $("chatRoom").value;
  const chatPath = getChatPath(roomType);
  if (!chatPath) {
    $("chatMessages").innerHTML = '<p class="muted">Complete your course and section profile to access your class chat.</p>';
    return;
  }
  const messagesRef = dbQuery(ref(realtimeDB, chatPath), limitToLast(50));
  activeChatListener = onValue(messagesRef, snapshot => {
    const messages = snapshot.val() || {};
    const entries = Object.entries(messages);
    $("chatMessages").innerHTML = entries.map(([messageId, message]) => `
      <div class="chat-message ${message.uid === currentUser.uid ? "mine" : ""}">
        <strong>${escapeHTML(message.name || "Student")}</strong>
        <p>${escapeHTML(message.text || "")}</p>
        <small>${message.timestamp ? new Date(message.timestamp).toLocaleString() : ""}</small>
        ${message.uid === currentUser.uid ? `<button type="button" class="text-button delete-chat-message" data-id="${escapeHTML(messageId)}">Delete</button>` : ""}
      </div>`).join("") || '<p class="muted">No messages yet. Say hello!</p>';
    $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
  }, error => {
    console.error("Chat loading error:", error);
    notify(`Could not load messages: ${error.code || error.message}`);
    $("chatMessages").innerHTML = `<p class="error-text">Could not load messages: ${escapeHTML(error.code || error.message)}</p>`;
  });
}

$("chatRoom")?.addEventListener("change", setupChat);

$("chatMessages")?.addEventListener("click", async event => {
  const button = event.target.closest(".delete-chat-message");
  if (!button || !currentUser) return;
  if (!confirm("Delete this message?")) return;
  const path = getChatPath($("chatRoom").value);
  if (!path) return;
  try {
    const messageRef = ref(realtimeDB, `${path}/${button.dataset.id}`);
    const snapshot = await get(messageRef);
    if (!snapshot.exists() || snapshot.val().uid !== currentUser.uid) {
      notify("You can only delete your own messages."); return;
    }
    await remove(messageRef);
    notify("Message deleted.");
  } catch (error) {
    console.error("Message deletion error:", error);
    notify(`Could not delete message: ${error.code || error.message}`);
  }
});

$("chatForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser) { notify("Please sign in first."); return; }
  const messageText = $("chatInput").value.trim();
  if (!messageText) return;
  const chatPath = getChatPath($("chatRoom").value);
  if (!chatPath) { notify("Complete your course and section profile first."); return; }
  try {
    const messageRef = push(ref(realtimeDB, chatPath));
    await set(messageRef, { uid: currentUser.uid, name: getStudentName(), text: messageText, timestamp: Date.now() });
    $("chatInput").value = "";
  } catch (error) {
    console.error("Message send error:", error);
    notify(`Message could not be sent: ${error.code || error.message}`);
  }
});

/* =====================================
   DASHBOARD LISTENERS
===================================== */

function startDashboardListeners() {
  if (!currentUser) return;

  loadSchedule();
  loadStudents();
  loadLeaderboard();
  loadAnnouncements();
}

/* =====================================
   INITIAL SETUP
===================================== */

document.addEventListener("DOMContentLoaded", () => {
  console.log("EngiNerdz is ready!");
});