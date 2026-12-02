import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut, updateProfile }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, addDoc, query, orderBy, getDocs }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCCtXotHJKdUKFcHYa6S7ex7iUoBESpxoM",
  authDomain: "harvest-a4d42.firebaseapp.com",
  projectId: "harvest-a4d42",
  appId: "1:263438181254:web:350e65608b5471293a0207"
};
const MODELL_TEXT = "gemini-2.5-flash";
const MODELL_BILD = "gemini-2.5-flash-image";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = (id) => document.getElementById(id);

let nutzer = null;
let verlauf = [];
let gedaechtnis = "";
let anhang = null;
let wach = false;
let bildschirmStream = null;

// ---------- Anmeldung ----------
$("registerBtn").onclick = async () => {
  try {
    const k = await createUserWithEmailAndPassword(auth, $("email").value, $("passwort").value);
    await updateProfile(k.user, { displayName: $("name").value || "Harvest" });
    $("titel").textContent = (k.user.displayName) + " Industries";
  } catch (e) { $("loginFehler").textContent = e.message; }
};
$("loginBtn").onclick = async () => {
  try { await signInWithEmailAndPassword(auth, $("email").value, $("passwort").value); }
  catch (e) { $("loginFehler").textContent = e.message; }
};
$("googleBtn").onclick = async () => {
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { $("loginFehler").textContent = e.message; }
};
$("logoutBtn").onclick = () => signOut(auth);

onAuthStateChanged(auth, async (u) => {
  nutzer = u;
  $("loginBox").classList.toggle("versteckt", !!u);
  $("app").classList.toggle("versteckt", !u);
  if (!u) { $("titel").textContent = "Harvest Industries"; return; }
  const name = u.displayName || (u.email ? u.email.split("@")[0] : "Harvest");
  $("titel").textContent = name + " Industries";
  await ladeEinstellungen();
  await ladeGedaechtnis();
  await ladeChat();
});

// ---------- Hintergrund ----------
async function ladeEinstellungen() {
  const d = await getDoc(doc(db, "nutzer", nutzer.uid));
  const bild = d.exists() ? d.data().hintergrund : null;
  $("hintergrund").style.backgroundImage = bild ? "url(" + bild + ")" : "";
}
function verkleinern(datei, max) {
  return new Promise((ok) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const f = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = img.width * f; c.height = img.height * f;
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        ok(c.toDataURL("image/jpeg", 0.8));
      };
      img.src = r.result;
    };
    r.readAsDataURL(datei);
  });
}
$("einstellungenBtn").onclick = () => $("einstellungen").classList.remove("versteckt");
$("einstellungenZu").onclick = () => $("einstellungen").classList.add("versteckt");
$("hintergrundDatei").onchange = async (e) => {
  const datei = e.target.files[0]; if (!datei) return;
  const bild = await verkleinern(datei, 1400);
  await setDoc(doc(db, "nutzer", nutzer.uid), { hintergrund: bild }, { merge: true });
  $("hintergrund").style.backgroundImage = "url(" + bild + ")";
};
$("hintergrundReset").onclick = async () => {
  await setDoc(doc(db, "nutzer", nutzer.uid), { hintergrund: null }, { merge: true });
  $("hintergrund").style.backgroundImage = "";
};

// ---------- Gespeicherte Chats und Gedächtnis ----------
async function ladeGedaechtnis() {
  const d = await getDoc(doc(db, "nutzer", nutzer.uid));
  gedaechtnis = d.exists() && d.data().gedaechtnis ? d.data().gedaechtnis : "";
}
async function ladeChat() {
  $("chat").innerHTML = ""; verlauf = [];
  const q = query(collection(db, "nutzer", nutzer.uid, "chat"), orderBy("zeit"));
  const snap = await getDocs(q);
  snap.forEach((s) => {
    const n = s.data();
    verlauf.push({ role: n.rolle, parts: [{ text: n.text }] });
    zeige(n.rolle === "user" ? "nutzer" : "harvest", n.text);
  });
}
async function speichere(rolle, text) {
  await addDoc(collection(db, "nutzer", nutzer.uid, "chat"), { rolle, text, zeit: Date.now() });
}
async function merkeDir(frage, antwort) {
  try {
    const r = await gemini(MODELL_TEXT, {
      contents: [{ role: "user", parts: [{ text:
        "Bisheriges Gedächtnis: " + gedaechtnis + "\nNeue Nachricht des Nutzers: " + frage +
        "\nSchreibe das Gedächtnis neu, in höchstens 800 Zeichen, nur dauerhaft Wichtiges wie Name, Vorlieben, Ziele. Nur den Text." }] }]
    });
    gedaechtnis = r.candidates[0].content.parts[0].text;
    await setDoc(doc(db, "nutzer", nutzer.uid), { gedaechtnis }, { merge: true });
  } catch (e) {}
}

// ---------- Chat anzeigen ----------
function zeige(wer, text, bildUrl) {
  const d = document.createElement("div");
  d.className = "nachricht " + wer;
  d.textContent = text;
  if (bildUrl) { const i = document.createElement("img"); i.src = bildUrl; d.appendChild(i); }
  $("chat").appendChild(d);
  $("chat").scrollTop = $("chat").scrollHeight;
}
function sprechen(text) {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "de-DE";
  speechSynthesis.speak(u);
}

// ---------- Verbindung zum Server ----------
async function gemini(modell, body) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ modell, body })
  });
  return await res.json();
}

// ---------- Datei-Anhang ----------
$("datei").onchange = (e) => {
  const datei = e.target.files[0]; if (!datei) return;
  const r = new FileReader();
  r.onload = () => {
    anhang = { mime: datei.type || "text/plain", daten: r.result.split(",")[1], name: datei.name };
    $("status").textContent = "Angehängt: " + datei.name;
  };
  r.readAsDataURL(datei);
};

// ---------- Bildschirm teilen ----------
$("bildschirmBtn").onclick = async () => {
  if (bildschirmStream) {
    bildschirmStream.getTracks().forEach((t) => t.stop());
    bildschirmStream = null; $("bildschirmBtn").textContent = "Bildschirm teilen"; return;
  }
  try {
    bildschirmStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    $("bildschirmBtn").textContent = "Teilen beenden (läuft)";
    bildschirmStream.getVideoTracks()[0].onended = () => {
      bildschirmStream = null; $("bildschirmBtn").textContent = "Bildschirm teilen";
    };
  } catch (e) { $("status").textContent = "Bildschirm teilen nicht möglich"; }
};
async function bildschirmFoto() {
  if (!bildschirmStream) return null;
  const v = document.createElement("video");
  v.srcObject = bildschirmStream; await v.play();
  const c = document.createElement("canvas");
  c.width = Math.min(v.videoWidth, 1280);
  c.height = c.width * v.videoHeight / v.videoWidth;
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.7).split(",")[1];
}

// ---------- Fragen ----------
async function fragen(frage) {
  if (!nutzer || !frage) return;
  zeige("nutzer", frage);
  $("status").textContent = "Harvest denkt nach...";

  const wollBild = /\b(erstell|mal|zeichne|generier)\w*\b.*\bbild\b|\bbild von\b/i.test(frage);
  if (wollBild) {
    const r = await gemini(MODELL_BILD, { contents: [{ role: "user", parts: [{ text: frage }] }] });
    const teile = r.candidates && r.candidates[0].content.parts;
    const bild = teile && teile.find((t) => t.inlineData);
    if (bild) {
      zeige("harvest", "Hier ist dein Bild.", "data:" + bild.inlineData.mimeType + ";base64," + bild.inlineData.data);
      sprechen("Hier ist dein Bild.");
    } else {
      zeige("harvest", "Dieses Bild kann ich nicht erstellen.");
    }
    $("status").textContent = "Ich höre zu...";
    return;
  }

  const teile = [{ text: frage }];
  if (anhang) { teile.push({ inlineData: { mimeType: anhang.mime, data: anhang.daten } }); anhang = null; }
  const foto = await bildschirmFoto();
  if (foto) teile.push({ inlineData: { mimeType: "image/jpeg", data: foto } });

  verlauf.push({ role: "user", parts: teile });
  await speichere("user", frage);

  const r = await gemini(MODELL_TEXT, {
    systemInstruction: { parts: [{ text:
      "Du bist Harvest, ein hilfreicher, freundlicher Assistent für Kinder und Erwachsene. Antworte auf Deutsch und kurz. " +
      "Keine Inhalte ab 18. Wichtige Dinge über den Nutzer: " + gedaechtnis }] },
    contents: verlauf
  });
  if (!r.candidates) { zeige("harvest", "Fehler: " + JSON.stringify(r)); return; }
  const antwort = r.candidates[0].content.parts[0].text;
  verlauf.push({ role: "model", parts: [{ text: antwort }] });
  await speichere("model", antwort);
  zeige("harvest", antwort);
  sprechen(antwort);
  $("status").textContent = "Ich höre zu...";
  merkeDir(frage, antwort);
}

$("senden").onclick = () => { const t = $("text").value.trim(); if (t) { $("text").value = ""; fragen(t); } };
$("text").addEventListener("keydown", (e) => { if (e.key === "Enter") $("senden").click(); });

// ---------- Sprache ----------
const Erkennung = window.SpeechRecognition || window.webkitSpeechRecognition;
function hoeren(dauerhaft) {
  if (!Erkennung) { $("status").textContent = "Spracherkennung geht hier nicht. Tippe unten."; return; }
  const r = new Erkennung();
  r.lang = "de-DE";
  r.continuous = dauerhaft;
  r.onresult = (e) => {
    const satz = e.results[e.results.length - 1][0].transcript.trim();
    if (!dauerhaft) { fragen(satz); return; }
    if (!wach && satz.toLowerCase().includes("jarvis")) { wach = true; sprechen("Ja, ich bin da."); }
    else if (wach) fragen(satz);
  };
  if (dauerhaft) r.onend = () => r.start();
  r.start();
}
$("mikro").onclick = () => hoeren(false);
hoeren(true);
