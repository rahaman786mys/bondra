(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const desk = byId("desk");
  const play = byId("play");
  const playLabel = byId("play-label");
  const seek = byId("seek");
  const clock = byId("clock");
  const sound = byId("sound");
  const narration = byId("narration");
  const transcript = byId("transcript");
  const chapterList = byId("chapter-list");
  const chapterCount = byId("chapter-count");
  const captionTitle = byId("caption-title");
  const captionText = byId("caption-text");
  const receiptRail = byId("preprod-receipts");
  const network = byId("network");
  const duration = Number(desk.closest(".player").dataset.duration);
  const prefersStill = window.matchMedia("(prefers-reduced-motion: reduce)");
  const stillRequested = new URLSearchParams(window.location.search).get("still") === "1";
  const networkLabels = {
    simulation: "Simulation",
    historical: "Historical Preprod",
    board: "Local Preprod board",
    model: "Pilot proposal",
  };

  const numberLabel = (number) => String(number).padStart(2, "0");
  const timeLabel = (time) => {
    const seconds = Math.floor(time);
    return `${Math.floor(seconds / 60)}:${numberLabel(seconds % 60)}`;
  };

  const chapters = Array.from(transcript.querySelectorAll("[data-still]"), (entry, index) => {
    const lines = Array.from(entry.querySelectorAll(".line"), (line) => ({
      start: Number(line.dataset.at),
      text: line.textContent,
    }));
    const start = lines[0].start;
    const title = entry.querySelector("h3").textContent;
    const name = entry.dataset.label;
    const item = document.createElement("li");
    const button = document.createElement("button");
    const indexLabel = document.createElement("span");

    button.type = "button";
    button.setAttribute("aria-label", `${name}: ${title}, ${timeLabel(start)}`);
    indexLabel.className = "chapter-index";
    indexLabel.setAttribute("aria-hidden", "true");
    indexLabel.textContent = numberLabel(index + 1);
    button.append(indexLabel, name);
    button.addEventListener("click", () => seekTo(start));
    item.append(button);
    chapterList.append(item);

    return { name, start, title, lines, still: Number(entry.dataset.still), kind: entry.dataset.kind, button };
  });

  const cue = Object.fromEntries(chapters.map(({ name, start }) => [name, start]));
  const artwork = Object.fromEntries(Array.from(desk.querySelectorAll("[id]"), (node) => [node.id, node]));

  let elapsed = 0;
  let playOrigin = null;
  let frame;
  let shownChapter = -1;
  let shownSecond = -1;
  let drawnTime = -1;
  let narrationFailed = false;

  function ease(t, start, end) {
    const progress = Math.min(1, Math.max(0, (t - start) / (end - start)));
    return progress * progress * (3 - 2 * progress);
  }

  const mix = (from, to, progress) => from + (to - from) * progress;

  function setAttr(node, name, value) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }

  function setText(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function opacity(id, value) {
    setAttr(artwork[id], "opacity", value.toFixed(3));
  }

  function pose(x, y, angle, scale) {
    return `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${angle.toFixed(2)}) scale(${scale.toFixed(3)})`;
  }

  function move(id, x, y, angle = 0, scale = 1) {
    setAttr(artwork[id], "transform", pose(x, y, angle, scale));
  }

  function scene(id, t, start, end) {
    opacity(id, ease(t, start - .18, start + .52) * (1 - ease(t, end - .55, end + .12)));
  }

  function stamp(id, t, at, x, y, angle) {
    const impact = ease(t, at, at + .36);
    move(id, x, y, angle - 6 * (1 - impact), mix(1.2, 1, impact));
    opacity(id, impact);
  }

  function drawReserve(t) {
    scene("reserve", t, cue.Reserve, cue.Issue);
    const funding = ease(t, 6.35, 9.02);
    move("reserve-coin", mix(275, 460, funding), 269 - 42 * Math.sin(Math.PI * funding), 62 * funding);
    opacity("reserve-coin", ease(t, 6.12, 6.5) * (1 - ease(t, 8.68, 9.04)));
    stamp("funded-stamp", t, 8.96, 256, 279, -5);
  }

  // The same certificate and remaining stubs slide between the two dockets.
  // Coupon one detaches into desk coordinates, so it stays behind during the handoff.
  function drawCertificate(t) {
    const cover = 1 - ease(t, cue.Reserve - .55, cue.Reserve + .06);
    opacity("cover", cover);
    scene("press", t, cue.Issue, cue.Coupon);
    scene("dockets", t, cue.Coupon, cue.Maturity);

    const pushIn = ease(t, 0, cue.Reserve);
    const issue = ease(t, cue.Issue - .1, 13.55);
    const docket = ease(t, 16.9, 18.45);
    const transfer = ease(t, 23.95, 27.02);
    const lift = Math.sin(Math.PI * transfer);
    const graduate = ease(t, 31.85, 33.17);
    const isSpecimen = t < cue.Reserve + .14;
    const x = isSpecimen ? 420 : mix(mix(449, 420, issue), mix(220, 620, transfer), docket);
    const y = isSpecimen ? mix(260, 264, pushIn) : mix(mix(304, 266, issue), 244, docket) - 26 * lift + 14 * graduate;
    const angle = isSpecimen ? mix(-6, -3.7, pushIn) : mix(-7, -2, issue) - 6 * lift;
    const scale = isSpecimen ? mix(1.28, 1.32, pushIn) : mix(mix(.83, 1.02, issue), .66, docket) - .05 * graduate;
    const certificatePose = pose(x, y, angle, scale);
    const certificateOpacity = isSpecimen ? cover : ease(t, cue.Issue, 12.48) * (1 - graduate);

    setAttr(artwork.certificate, "transform", certificatePose);
    opacity("certificate", certificateOpacity);
    const seal = isSpecimen ? 1 : ease(t, 14, 14.52);
    move("wax-seal", 86, 84, 8 * (1 - seal), mix(1.48, 1, seal));
    opacity("wax-seal", seal);

    const tear = ease(t, 18.55, 20.45);
    if (tear === 0) {
      setAttr(artwork["coupon-one"], "transform", `${certificatePose} translate(184 -93)`);
    } else {
      const radians = -2 * Math.PI / 180;
      const stubX = 220 + .66 * (184 * Math.cos(radians) + 93 * Math.sin(radians));
      const stubY = 244 + .66 * (184 * Math.sin(radians) - 93 * Math.cos(radians));
      // Pull into the gutter before dropping below the certificate and sliding into the ledger.
      const outward = ease(t, 18.55, 19.18);
      const drop = ease(t, 18.89, 20.06);
      const settle = ease(t, 19.71, 20.45);
      const couponX = mix(mix(stubX, 415, outward), 140, settle);
      const couponY = mix(stubY, 401, drop) - 9 * Math.sin(Math.PI * outward);
      move("coupon-one", couponX, couponY, mix(-2, -8, tear), mix(.66, .93, tear));
    }
    opacity("coupon-one", tear > 0 ? 1 - ease(t, cue.Maturity - .55, cue.Maturity + .12) : certificateOpacity);
    opacity("paid-mark", ease(t, 21.15, 21.63));
    opacity("coupon-ledger", ease(t, 17.85, 18.4) * (1 - ease(t, 22.83, 23.46)));
    setText(artwork["coupon-status"], t < 21.15 ? "Claim when due" : "Redeemed");
    opacity("buyer-label", ease(t, 23.5, 24.14));
    opacity("transfer-route", ease(t, 23.5, 24.14) * (1 - ease(t, 26.5, 27.25)));
    opacity("buyer-claims", ease(t, 26.58, 27.25));
    opacity("coupon-two", 1 - ease(t, 31.4, 32.08));
    opacity("coupon-three", 1 - ease(t, 31.73, 32.39));
    opacity("coupon-four", 1 - ease(t, 32.07, 32.7));

    scene("maturity", t, cue.Maturity, cue.Borrow);
    const ticket = ease(t, 32.6, 34.05);
    move("principal-ticket", mix(168, 145, ticket), mix(174, 158, ticket), mix(-7, -4, ticket));
    opacity("principal-ticket", ticket);
    stamp("principal-paid", t, 35.18, 447, 190, -9);
  }

  function drawLoanDesk(t) {
    scene("loan", t, cue.Borrow, cue.Receipts);
    const payout = ease(t, 37.62, 39.94);
    move("loan-payout", mix(213, 349, payout), 292 - 26 * Math.sin(Math.PI * payout), mix(-9, 0, payout));
    opacity("loan-payout", ease(t, 37.56, 38.11));
    stamp("note-mint", t, 39.84, 240, 252, -5);

    const archiveLight = ease(t, 41.28, 42.03) * (1 - ease(t, 50.4, 51.47));
    const boardLight = ease(t, 66.6, 67.42) * (1 - ease(t, 72.09, 73));
    opacity("archive-light", Math.max(archiveLight, boardLight));
    scene("archive", t, cue.Receipts, cue.Exits);
    const open = ease(t, 41.64, 42.72);
    move("open-slip", mix(53, 81, open), mix(163, 139, open), mix(-8, -2, open));
    opacity("open-slip", open);
    const repay = ease(t, 42.05, 43.37);
    move("repay-slip", mix(475, 440, repay), mix(169, 135, repay), mix(7, 2, repay));
    opacity("repay-slip", repay);

    scene("exits", t, cue.Exits, cue.Settings);
    stamp("repay-burn", t, 52.54, 176, 261, -4);
    stamp("liquidate-burn", t, 56.35, 513, 261, 3);

    scene("settings", t, cue.Settings, cue.Board);
    stamp("proposed-mark", t, 60.54, 105, 228, -4);
    stamp("applied-mark", t, 63.92, 479, 228, -4);

    scene("board", t, cue.Board, cue.Pilot);
    const board = ease(t, cue.Board - .12, cue.Board + .8);
    move("board", 0, 7 * (1 - board));
    opacity("pilot", ease(t, cue.Pilot - .18, cue.Pilot + .6));
    const title = ease(t, cue.Pilot, cue.Pilot + 1.05);
    move("pilot-title", 0, 15 * (1 - title));
    opacity("pilot-title", title);
    opacity("pilot-copy", ease(t, 73.95, 74.73));
  }

  function updateArtwork() {
    const time = stillRequested || prefersStill.matches ? chapters[shownChapter].still : elapsed;
    if (time === drawnTime) return;
    drawnTime = time;
    drawReserve(time);
    drawCertificate(time);
    drawLoanDesk(time);
  }

  function show() {
    const index = chapters.findLastIndex((chapter) => chapter.start <= elapsed);
    const chapter = chapters[index];
    const line = chapter.lines.findLast((line) => line.start <= elapsed);

    if (index !== shownChapter) {
      chapters[shownChapter]?.button.removeAttribute("aria-current");
      chapter.button.setAttribute("aria-current", "step");
      chapterCount.textContent = `${numberLabel(index + 1)} / ${numberLabel(chapters.length)}`;
      captionTitle.textContent = chapter.title;
      network.dataset.kind = chapter.kind;
      network.textContent = networkLabels[chapter.kind];
      receiptRail.classList.toggle("is-current", chapter.kind === "historical");
    }
    setText(captionText, line.text);

    const second = Math.floor(elapsed);
    if (second !== shownSecond || index !== shownChapter) {
      seek.value = String(second);
      seek.setAttribute("aria-valuetext", `${timeLabel(second)} of ${timeLabel(duration)}. ${chapter.title}`);
      clock.textContent = `${timeLabel(second)} / ${timeLabel(duration)}`;
      shownSecond = second;
    }
    shownChapter = index;
    updateArtwork();
  }

  function updatePlayButton() {
    if (playOrigin !== null) {
      play.dataset.state = "playing";
      playLabel.textContent = "Pause";
    } else if (elapsed === duration) {
      play.dataset.state = "ended";
      playLabel.textContent = "Replay";
    } else {
      play.dataset.state = "ready";
      playLabel.textContent = elapsed > 0 ? "Resume" : "Play film";
    }
  }

  function narrationUnavailable() {
    if (narrationFailed) return;
    narrationFailed = true;
    sound.setAttribute("aria-disabled", "true");
    sound.setAttribute("aria-pressed", "false");
    sound.title = "Narration unavailable";
    byId("sound-status").textContent = "Narration unavailable. Captions are still on.";
  }

  // The visual clock keeps running if audio fails to start, stalls, or is muted.
  function timeAt(now) {
    return Math.min(duration, Math.max(0, (now - playOrigin) / 1000));
  }

  function syncNarration(position, tolerance) {
    if (narrationFailed || narration.readyState < HTMLMediaElement.HAVE_METADATA) return;
    const time = Math.min(position, narration.duration);
    if (Math.abs(time - narration.currentTime) > tolerance) narration.currentTime = time;
  }

  function alignPlayingNarration() {
    if (playOrigin !== null && !narration.paused && !narration.seeking) {
      syncNarration(timeAt(performance.now()), .28);
    }
  }

  function tick(now) {
    if (playOrigin === null) return;
    elapsed = timeAt(now);
    show();
    if (elapsed < duration) {
      frame = requestAnimationFrame(tick);
    } else {
      playOrigin = null;
      narration.pause();
      updatePlayButton();
    }
  }

  function pause() {
    if (playOrigin === null) return;
    cancelAnimationFrame(frame);
    elapsed = timeAt(performance.now());
    playOrigin = null;
    narration.pause();
    show();
    updatePlayButton();
  }

  function seekTo(position) {
    pause();
    elapsed = position;
    shownSecond = -1;
    syncNarration(elapsed, 0);
    show();
    updatePlayButton();
  }

  play.addEventListener("click", () => {
    if (playOrigin !== null) {
      pause();
      return;
    }
    if (elapsed === duration) seekTo(0);
    playOrigin = performance.now() - elapsed * 1000;
    if (!narrationFailed) {
      syncNarration(elapsed, 0);
      narration.play().catch((error) => {
        if (error.name !== "AbortError") narrationUnavailable();
      });
    }
    updatePlayButton();
    frame = requestAnimationFrame(tick);
  });

  seek.addEventListener("input", () => seekTo(seek.valueAsNumber));
  sound.addEventListener("click", () => {
    if (narrationFailed) return;
    narration.muted = !narration.muted;
    sound.setAttribute("aria-pressed", String(!narration.muted));
  });
  narration.addEventListener("playing", alignPlayingNarration);
  narration.addEventListener("timeupdate", alignPlayingNarration);
  narration.addEventListener("error", narrationUnavailable);
  if (narration.error) narrationUnavailable();

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
  });
  prefersStill.addEventListener("change", updateArtwork);

  transcript.open = window.location.hash === "#transcript";
  if (window.location.protocol !== "file:") byId("demo-link").href = "../";
  seek.max = String(duration);
  show();
  byId("controls").hidden = false;
  byId("chapters").hidden = false;
  chapterCount.hidden = false;
})();
