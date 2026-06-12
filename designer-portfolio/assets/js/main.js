/* Isla Renn folio — interactions & scroll choreography */
(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hasGsap = typeof gsap !== "undefined";
  if (hasGsap && typeof ScrollTrigger !== "undefined") gsap.registerPlugin(ScrollTrigger);

  /* ---------- text splitting ---------- */
  function splitChars(el) {
    var text = el.textContent;
    el.textContent = "";
    el.setAttribute("aria-label", text);
    for (var i = 0; i < text.length; i++) {
      var s = document.createElement("span");
      s.className = "ch";
      s.setAttribute("aria-hidden", "true");
      s.textContent = text[i] === " " ? " " : text[i];
      el.appendChild(s);
    }
    return el.querySelectorAll(".ch");
  }

  function splitWords(el) {
    var words = el.textContent.trim().split(/\s+/);
    el.setAttribute("aria-label", words.join(" "));
    el.textContent = "";
    words.forEach(function (w, i) {
      var s = document.createElement("span");
      s.className = "word";
      s.setAttribute("aria-hidden", "true");
      s.textContent = w;
      el.appendChild(s);
      if (i < words.length - 1) el.appendChild(document.createTextNode(" "));
    });
    return el.querySelectorAll(".word");
  }

  /* ---------- preloader + hero intro ---------- */
  var preloader = document.getElementById("preloader");
  var countEl = document.getElementById("preloaderCount");

  function heroIntro() {
    if (!hasGsap || reduceMotion) return;
    var tl = gsap.timeline({ defaults: { ease: "power4.out" } });
    document.querySelectorAll(".hero [data-split]").forEach(function (el, i) {
      tl.from(splitChars(el), {
        yPercent: 110,
        rotate: 4,
        duration: 1.1,
        stagger: 0.045
      }, i * 0.12);
    });
    tl.from(".hero [data-reveal], .hero__scroll", {
      y: 24, autoAlpha: 0, duration: 0.9, stagger: 0.07
    }, 0.45);
  }

  function dismissPreloader() {
    document.body.removeAttribute("data-loading");
    if (!hasGsap || reduceMotion) {
      preloader.remove();
      return;
    }
    gsap.to(preloader, {
      clipPath: "inset(0 0 100% 0)",
      duration: 0.9,
      ease: "power4.inOut",
      onComplete: function () { preloader.remove(); }
    });
    heroIntro();
  }

  if (!hasGsap || reduceMotion) {
    countEl.textContent = "100";
    dismissPreloader();
  } else {
    gsap.set(preloader, { clipPath: "inset(0 0 0% 0)" });
    var counter = { v: 0 };
    gsap.to(counter, {
      v: 100,
      duration: 1.4,
      ease: "power2.inOut",
      onUpdate: function () { countEl.textContent = String(Math.round(counter.v)).padStart(2, "0"); },
      onComplete: dismissPreloader
    });
  }

  /* ---------- scroll-driven animation ---------- */
  if (hasGsap && !reduceMotion && typeof ScrollTrigger !== "undefined") {

    // section titles: chars rise in
    document.querySelectorAll("[data-split-scroll]").forEach(function (el) {
      gsap.from(splitChars(el), {
        yPercent: 110,
        duration: 0.9,
        ease: "power4.out",
        stagger: 0.03,
        scrollTrigger: { trigger: el, start: "top 88%" }
      });
    });

    // generic reveals outside the hero
    document.querySelectorAll("[data-reveal]").forEach(function (el) {
      if (el.closest(".hero")) return;
      gsap.from(el, {
        y: 28, autoAlpha: 0, duration: 0.9, ease: "power3.out",
        scrollTrigger: { trigger: el, start: "top 90%" }
      });
    });

    // pinned horizontal work gallery — desktop only
    ScrollTrigger.matchMedia({
      "(min-width: 901px)": function () {
        var track = document.getElementById("workTrack");
        var pin = document.getElementById("workPin");
        var getDistance = function () { return track.scrollWidth - window.innerWidth; };
        gsap.to(track, {
          x: function () { return -getDistance(); },
          ease: "none",
          scrollTrigger: {
            trigger: pin,
            start: "top 12%",
            end: function () { return "+=" + getDistance(); },
            pin: true,
            scrub: 1,
            invalidateOnRefresh: true,
            anticipatePin: 1
          }
        });
        gsap.utils.toArray(".card__visual svg").forEach(function (svg) {
          gsap.fromTo(svg, { xPercent: -4 }, {
            xPercent: 4, ease: "none",
            scrollTrigger: { trigger: pin, start: "top 12%", end: function () { return "+=" + getDistance(); }, scrub: 1 }
          });
        });
      },
      "(max-width: 900px)": function () {
        gsap.utils.toArray(".work .card").forEach(function (card) {
          gsap.from(card, {
            y: 60, autoAlpha: 0, duration: 0.9, ease: "power3.out",
            scrollTrigger: { trigger: card, start: "top 92%" }
          });
        });
      }
    });

    // about statement: words light up as you scroll
    document.querySelectorAll("[data-words]").forEach(function (el) {
      gsap.to(splitWords(el), {
        opacity: 1,
        stagger: 0.06,
        ease: "none",
        scrollTrigger: { trigger: el, start: "top 78%", end: "bottom 45%", scrub: true }
      });
    });

    // stat counters
    document.querySelectorAll("[data-counter]").forEach(function (el) {
      var target = parseInt(el.getAttribute("data-counter"), 10);
      var suffix = el.getAttribute("data-suffix") || "";
      var obj = { v: 0 };
      gsap.to(obj, {
        v: target,
        duration: 1.6,
        ease: "power2.out",
        onUpdate: function () { el.textContent = Math.round(obj.v) + suffix; },
        scrollTrigger: { trigger: el, start: "top 88%" }
      });
    });
  } else {
    // no-motion path: make sure stats show final values
    document.querySelectorAll("[data-counter]").forEach(function (el) {
      el.textContent = el.getAttribute("data-counter") + (el.getAttribute("data-suffix") || "");
    });
    document.querySelectorAll(".about__statement .word, .about__statement").forEach(function (el) {
      el.style.opacity = 1;
    });
  }

  /* ---------- custom cursor ---------- */
  var cursor = document.getElementById("cursor");
  if (cursor && window.matchMedia("(pointer: fine)").matches && !reduceMotion && hasGsap) {
    var dot = cursor.querySelector(".cursor__dot");
    var ring = cursor.querySelector(".cursor__ring");
    var dotX = gsap.quickTo(dot, "x", { duration: 0.08, ease: "power2.out" });
    var dotY = gsap.quickTo(dot, "y", { duration: 0.08, ease: "power2.out" });
    var ringX = gsap.quickTo(ring, "x", { duration: 0.35, ease: "power3.out" });
    var ringY = gsap.quickTo(ring, "y", { duration: 0.35, ease: "power3.out" });
    window.addEventListener("pointermove", function (e) {
      dotX(e.clientX); dotY(e.clientY);
      ringX(e.clientX); ringY(e.clientY);
    }, { passive: true });

    document.querySelectorAll("[data-hover]").forEach(function (el) {
      el.addEventListener("mouseenter", function () { document.body.classList.add("is-hovering"); });
      el.addEventListener("mouseleave", function () { document.body.classList.remove("is-hovering"); });
    });
  }

  /* ---------- magnetic CTA ---------- */
  if (hasGsap && !reduceMotion && window.matchMedia("(pointer: fine)").matches) {
    document.querySelectorAll("[data-magnetic]").forEach(function (el) {
      var xTo = gsap.quickTo(el, "x", { duration: 0.5, ease: "power3.out" });
      var yTo = gsap.quickTo(el, "y", { duration: 0.5, ease: "power3.out" });
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        xTo((e.clientX - (r.left + r.width / 2)) * 0.18);
        yTo((e.clientY - (r.top + r.height / 2)) * 0.25);
      });
      el.addEventListener("pointerleave", function () { xTo(0); yTo(0); });
    });
  }

  /* ---------- mobile menu ---------- */
  var burger = document.getElementById("burger");
  var menu = document.getElementById("overlayMenu");
  function setMenu(open) {
    burger.setAttribute("aria-expanded", String(open));
    burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    menu.setAttribute("aria-hidden", String(!open));
    menu.classList.toggle("is-open", open);
    document.body.style.overflow = open ? "hidden" : "";
  }
  burger.addEventListener("click", function () {
    setMenu(burger.getAttribute("aria-expanded") !== "true");
  });
  menu.querySelectorAll("a").forEach(function (a) {
    a.addEventListener("click", function () { setMenu(false); });
  });
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && menu.classList.contains("is-open")) setMenu(false);
  });

  /* ---------- Amsterdam clock ---------- */
  var timeEl = document.getElementById("localTime");
  function tickClock() {
    timeEl.textContent = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam"
    }).format(new Date());
  }
  tickClock();
  setInterval(tickClock, 30000);
})();
