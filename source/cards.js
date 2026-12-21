// Fills in the icons and turns the ring. window.frame(t) sets the picture for second t of the loop, so render.cjs can take
// every frame exactly. Open cards.html in a browser to watch it turn.
document.documentElement.classList.toggle('inter', !/Mac/.test(navigator.platform));
document.querySelectorAll('[data-i]').forEach((el) => { el.innerHTML = `<svg><use href="#${el.dataset.i}"/></svg>`; });

const banner = document.querySelector('#banner'), loop = +banner.dataset.loop;
window.frame = (t) => {
  // The eight modules stand in the ring twice, so half a turn is a full loop.
  banner.querySelector('.ringx').style.transform = `rotateY(${-11.25 - 180 * (t / loop)}deg)`;
  banner.querySelector('.core').style.transform = `translateY(${Math.sin((t / loop) * Math.PI * 4) * 4}px)`;
};
window.frame(0);
if (!navigator.webdriver) (function play(now) { window.frame((now / 1000) % loop); requestAnimationFrame(play); })(0);
