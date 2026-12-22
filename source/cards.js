document.documentElement.classList.toggle('inter', !/Mac/.test(navigator.platform));
document.querySelectorAll('[data-i]').forEach((el) => { el.innerHTML = `<svg><use href="#${el.dataset.i}"/></svg>`; });

const banner = document.querySelector('#banner'), loop = +banner.dataset.loop;
window.frame = (t) => {
  banner.querySelector('.ringx').style.transform = `rotateY(${-11.25 - 180 * (t / loop)}deg)`;
  banner.querySelector('.core').style.transform = `translateY(${Math.sin((t / loop) * Math.PI * 4) * 4}px)`;
};
window.frame(0);
if (!navigator.webdriver) (function play(now) { window.frame((now / 1000) % loop); requestAnimationFrame(play); })(0);
