(function () {
  const overlay = document.getElementById('intro');
  if (!overlay) return;
  const story = document.getElementById('introStory');
  const title = document.getElementById('introTitle');
  const skip = document.getElementById('introSkip');
  const enter = document.getElementById('introEnter');
  const replay = document.getElementById('introReplay');
  const qs = new URLSearchParams(location.search);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let timers = [], visible = false;

  function seen() { try { return localStorage.getItem('pku_intro_seen') === '1'; } catch (e) { return false; } }
  function markSeen() { try { localStorage.setItem('pku_intro_seen', '1'); } catch (e) {} }

  function clearTimers() { timers.forEach(clearTimeout); timers = []; }

  function start() {
    visible = true;
    clearTimers();
    overlay.classList.remove('off', 'hide');
    story.classList.remove('on'); title.classList.remove('on');
    // restart CSS animations
    void overlay.offsetWidth;
    if (reduce) {
      story.classList.remove('on'); title.classList.add('on');
    } else {
      story.classList.add('on');
      timers.push(setTimeout(() => { story.classList.remove('on'); title.classList.add('on'); }, 8800));
    }
  }

  function finish() {
    if (!visible) return;
    visible = false;
    clearTimers();
    markSeen();
    overlay.classList.add('hide');
    setTimeout(() => { if (!visible) overlay.classList.add('off'); }, 950);
  }

  skip.addEventListener('click', finish);
  enter.addEventListener('click', finish);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && visible) finish(); });
  if (replay) replay.addEventListener('click', () => {
    document.getElementById('about').classList.remove('show');
    story.classList.remove('on'); title.classList.remove('on');
    void overlay.offsetWidth;
    start();
  });

  const deep = ['leader', 'loc', 'series', 'heat', 'insight'].some(k => qs.get(k));
  if (deep || qs.get('intro') === '0' || (seen() && qs.get('intro') !== '1')) {
    overlay.classList.add('off');
  } else {
    start();
  }
})();
