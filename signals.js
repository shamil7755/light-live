'use strict';
/* Light Live — «Что мигает?»: камера (или ваш палец) замечает цвет и ритм чужого огня и подбирает, что это:
   самолёт, маяк, буй, спецтранспорт, сигнал о помощи… Плюс справочник световых сигналов и база маяков мира. */

const SG_COL = { r: ['#ff2a1a', 'красный', 'R'], y: ['#ffb000', 'жёлтый', 'Y'], g: ['#14ff5a', 'зелёный', 'G'], b: ['#2f6bff', 'синий', 'B'], w: ['#ffffff', 'белый', 'W'] };
const SG_KEYS = 'rygbw';
/* рисунок мигания: 'r.15 -.95' — красный 0,15 с, темнота 0,95 с */
const sgPat = s => s.split(' ').map(x => x[0] === '-' ? [null, +x.slice(1)] : [x[0], +x.slice(1)]);
const sgFl = (c, n, on, step, P) => { const a = []; for (let i = 0; i < n; i++) { a.push(c + on); a.push('-' + (i < n - 1 ? step - on : P - (n - 1) * step - on).toFixed(2)); } return a.join(' '); };
const sgAt = (pat, t) => { let T = 0; for (const p of pat) T += p[1]; let x = t % T; for (const [c, d] of pat) { if (x < d) return c; x -= d; } return null; };

/* ===== база сигналов =====
   lamps: [[x%, рисунок, размер]] — огоньки на картинке; spec — по каким признакам узнаём:
   c цвета · t вид (st постоянный, fl вспышки, lfl длинные, iso поровну, oc затмения) · g группы · P период, с · rate вспышек в минуту · d длина вспышки · seq чередование цветов · w вес */
const SG_CATS = { sky: [icon('plane'), 'Небо и аэродромы'], sea: [icon('anchor'), 'Море, маяки и буи'], road: [icon('car'), 'Спецслужбы и дорога'], sos: [icon('sos'), 'Просьба о помощи'], nat: [icon('moon'), 'Природа'] };
const SIGNALS = [
  // ---- небо ----
  { id: 'beacon', cat: 'sky', ic: '✈️', name: 'Самолёт: красный маячок', txt: 'Красная вспышка сверху и снизу фюзеляжа. По правилам мигает 40–100 раз в минуту, а где видно сразу два огня — до 180.',
    lamps: [[50, sgFl('r', 1, .12, 0, 1.15), 1.3], [12, 'r1', .7], [88, 'g1', .7]], spec: [{ c: 'r', t: 'fl', g: [1], rate: [38, 105], d: [.03, .35] }] },
  { id: 'strobe1', cat: 'sky', ic: '✈️', name: 'Самолёт: одиночный белый строб', txt: 'Короткая яркая белая вспышка на концах крыльев, 40–100 раз в минуту. Одиночная чаще бывает у Boeing — это примета любителей авиации, а не правило.',
    lamps: [[12, sgFl('w', 1, .07, 0, 1.1), 1.1], [88, sgFl('w', 1, .07, 0, 1.1), 1.1], [50, 'r.12 -.98', .8]], spec: [{ c: 'w', t: 'fl', g: [1], rate: [38, 105], d: [.02, .22] }] },
  { id: 'strobe2', cat: 'sky', ic: '✈️', name: 'Самолёт: двойной белый строб', txt: 'Две белые вспышки подряд и пауза. Чаще бывает у Airbus. У разных самолётов ритм и правда разный, но по одному огню модель точно не определить.',
    lamps: [[12, sgFl('w', 2, .06, .18, 1.1), 1.1], [88, sgFl('w', 2, .06, .18, 1.1), 1.1]], spec: [{ c: 'w', t: 'fl', g: [2], P: [.8, 1.7], d: [.02, .22] }] },
  { id: 'nav', cat: 'sky', ic: '✈️', name: 'Самолёт: бортовые огни', txt: 'Горят постоянно: красный — левое крыло, зелёный — правое, белый — хвост. Видите красный — летит влево от вас, зелёный — вправо, оба — на вас, только белый — от вас.',
    lamps: [[14, 'r1', 1], [86, 'g1', 1], [50, 'w1', .6]], spec: [{ c: 'rg', t: 'st' }] },
  { id: 'landing', cat: 'sky', ic: '🛬', name: 'Самолёт с включёнными фарами', txt: 'Очень яркий белый свет без мигания: самолёт заходит на посадку или летит почти на вас. Мигающие огни станут видны, когда он повернёт.',
    lamps: [[42, 'w1', 1.4], [58, 'w1', 1.4]], spec: [{ c: 'w', t: 'st', w: .7 }] },
  { id: 'drone', cat: 'sky', ic: '🛸', name: 'Дрон ночью', txt: 'В Евросоюзе ночью у любительского дрона обязан мигать зелёный огонь — чтобы не путали с самолётом. В США нужен проблесковый огонь, видимый за 3 мили (около 5 км).',
    lamps: [[50, 'g.4 -.4', 1.1], [25, 'r1', .5], [75, 'r1', .5]], spec: [{ c: 'g', t: 'fl iso', g: [1], rate: [20, 200], d: [.03, 1] }] },
  { id: 'iss', cat: 'sky', ic: '🛰️', name: 'Спутник или МКС', txt: 'Ровная белая точка плывёт по небу несколько минут и не мигает. Мигает — значит самолёт или вращающийся спутник.', lamps: [[50, 'w1', .7]], spec: [{ c: 'w', t: 'st', w: .6 }] },
  { id: 'aero', cat: 'sky', ic: '🛫', name: 'Маяк гражданского аэродрома', txt: 'Чередует белый и зелёный: 24–30 вспышек в минуту (США), 20–30 (другие страны). В Канаде — просто белая вспышка 20–30 раз в минуту.',
    lamps: [[50, 'w.25 -2 g.25 -2', 1.3]], spec: [{ seq: ['w', 'g'], rate: [18, 33] }, { c: 'w', t: 'fl', g: [1], rate: [19, 31], d: [.02, .6], w: .5 }] },
  { id: 'aeromil', cat: 'sky', ic: '🪖', name: 'Маяк военного аэродрома', txt: 'Две быстрые белые вспышки, затем зелёная (США).', lamps: [[50, 'w.2 -.4 w.2 -1.6 g.25 -1.8', 1.3]], spec: [{ seq: ['w', 'w', 'g'], rate: [12, 50] }] },
  { id: 'aeroh', cat: 'sky', ic: '🚁', name: 'Маяк вертолётной площадки', txt: 'Зелёный, жёлтый, белый по кругу, 30–45 вспышек в минуту. У больниц — белый, зелёный, жёлтый. Водный аэродром — белый и жёлтый.',
    lamps: [[50, 'g.25 -1.4 y.25 -1.4 w.25 -1.4', 1.3]], spec: [{ seq: ['g', 'y', 'w'], rate: [26, 50] }, { seq: ['w', 'g', 'y'], rate: [26, 50] }, { seq: ['w', 'y'], rate: [16, 36], w: .8 }] },
  { id: 'tower', cat: 'sky', ic: '🗼', name: 'Вышка, труба, кран: красный огонь', txt: 'Заградительный огонь, чтобы самолёт не задел высокое. Невысокие объекты светят красным постоянно, высокие медленно мигают — обычно 20–60 раз в минуту.',
    lamps: [[50, 'r1 -1', 1.1], [50, 'r1', .6]], spec: [{ c: 'r', t: 'st', w: .9 }, { c: 'r', t: 'fl iso lfl', g: [1], rate: [18, 62], d: [.2, 2] }] },
  { id: 'towerw', cat: 'sky', ic: '🏗️', name: 'Высокая вышка: белый строб', txt: 'Белые вспышки около 40 раз в минуту. На опорах ЛЭП — три лампы вспыхивают по очереди: средняя, верхняя, нижняя (60 в минуту).',
    lamps: [[50, sgFl('w', 1, .1, 0, 1.5), 1.2]], spec: [{ c: 'w', t: 'fl', g: [1], rate: [36, 62], d: [.02, .4], w: .85 }] },
  { id: 'wind', cat: 'sky', ic: '🌬️', name: 'Ветряки', txt: 'Красным: светит 1 с, пауза 0,5 с, светит 1 с, пауза 1,5 с (правило Германии). Целое поле ветряков мигает одновременно.', lamps: [[25, 'r1 -.5 r1 -1.5', .9], [50, 'r1 -.5 r1 -1.5', .9], [75, 'r1 -.5 r1 -1.5', .9]], spec: [{ c: 'r', g: [2], P: [3.6, 4.4], d: [.6, 1.3] }, { c: 'r', t: 'oc', g: [2], P: [3.6, 4.4] }] },
  { id: 'gun', cat: 'sky', ic: '🔫', name: 'Световая пушка с вышки', txt: 'Так диспетчер говорит с самолётом без радио. Зелёный: в воздухе — посадка разрешена, на земле — взлёт. Мигающий зелёный: вернись на посадку / рули. Красный: уступи и жди по кругу / стой. Мигающий красный: аэродром опасен / освободи полосу. Мигающий белый: возвращайся на стоянку. Красный-зелёный по очереди: крайняя осторожность.',
    lamps: [[20, 'g1', 1], [40, 'g.5 -.5', 1], [60, 'r1', 1], [80, 'r.5 -.5 g.5 -.5', 1]], spec: [{ seq: ['r', 'g'], w: .7 }] },
  // ---- море ----
  { id: 'light', cat: 'sea', ic: '🗼', name: 'Маяк', txt: 'У каждого маяка свой «почерк» — цвет, число вспышек и период. Например Fl(2) W 10s значит: две белые вспышки каждые 10 секунд. По почерку и карте моряк узнаёт, какой это маяк.',
    lamps: [[50, sgFl('w', 2, .35, 2.2, 8), 1.5]], spec: [{ c: 'wrgy', t: 'fl lfl oc iso', P: [2, 60], rate: [1, 49], w: .95 }, { c: 'wrg', t: 'fl lfl oc', P: [4, 60], g: 'any', w: .95 }] },
  { id: 'cardN', cat: 'sea', ic: '⬆️', name: 'Северный буй', txt: 'Белые быстрые вспышки без перерыва. Опасность южнее — обходите с севера.', lamps: [[50, sgFl('w', 1, .2, 0, 1), 1.1]], spec: [{ c: 'w', t: 'fl iso', g: [1], rate: [49, 125], d: [.1, .6], w: .8 }] },
  { id: 'cardE', cat: 'sea', ic: '➡️', name: 'Восточный буй', txt: 'Три белые вспышки и пауза (как 3 часа на циферблате), каждые 5 или 10 с. Обходите с востока.', lamps: [[50, sgFl('w', 3, .25, 1, 10), 1.1]], spec: [{ c: 'w', g: [3], P: [4.6, 10.6], d: [.08, .7] }] },
  { id: 'cardS', cat: 'sea', ic: '⬇️', name: 'Южный буй', txt: 'Шесть быстрых вспышек и одна длинная (6 часов), каждые 10 или 15 с. Обходите с юга.', lamps: [[50, 'w.2 -.6 w.2 -.6 w.2 -.6 w.2 -.6 w.2 -.6 w.2 -.6 w2 -5.4', 1.1]], spec: [{ c: 'w', g: [6], plus: 1, P: [9, 16] }, { c: 'w', g: [6, 1], P: [9, 16] }] },
  { id: 'cardW', cat: 'sea', ic: '⬅️', name: 'Западный буй', txt: 'Девять белых вспышек и пауза (9 часов), каждые 10 или 15 с. Обходите с запада.', lamps: [[50, sgFl('w', 9, .25, 1, 15), 1.1]], spec: [{ c: 'w', g: [9], P: [9, 16] }] },
  { id: 'danger', cat: 'sea', ic: '⚠️', name: 'Отдельная опасность', txt: 'Две белые вспышки и пауза: прямо под буем скала или затонувший корабль, вокруг можно пройти.', lamps: [[50, sgFl('w', 2, .4, 1.4, 5), 1.1]], spec: [{ c: 'w', g: [2], P: [4, 11], d: [.1, 1.2], w: .9 }] },
  { id: 'safe', cat: 'sea', ic: '🟢', name: 'Чистая вода', txt: 'Белый: поровну свет и темнота, или длинная вспышка раз в 10 с, или буква «А» азбукой Морзе. Вокруг безопасно.', lamps: [[50, 'w2 -8', 1.1]], spec: [{ c: 'w', t: 'lfl', g: [1], P: [9, 11] }, { c: 'w', t: 'iso', g: [1], P: [2, 12] }, { c: 'w', t: 'oc', g: [1], P: [3, 12], w: .7 }] },
  { id: 'special', cat: 'sea', ic: '🟡', name: 'Особый знак', txt: 'Жёлтый огонь в любом ритме: границы зон, кабели, якорные места, метеобуи.', lamps: [[50, sgFl('y', 1, .5, 0, 4), 1.1]], spec: [{ c: 'y', t: 'fl lfl iso', rate: [2, 49], d: [.1, 4] }] },
  { id: 'latR', cat: 'sea', ic: '🔴', name: 'Красный буй фарватера', txt: 'Край прохода. Европа, Азия, Африка, Австралия: оставляйте слева, входя с моря. Америка, Япония, Корея, Филиппины — наоборот, справа.', lamps: [[50, sgFl('r', 1, .5, 0, 4), 1.1]], spec: [{ c: 'r', t: 'fl lfl iso oc', P: [1, 15], d: [.15, 4], w: .85 }, { c: 'r', g: 'any', P: [3, 15], w: .85 }] },
  { id: 'latG', cat: 'sea', ic: '🟢', name: 'Зелёный буй фарватера', txt: 'Другой край прохода. Европа, Азия, Африка, Австралия: оставляйте справа, входя с моря. Америка, Япония, Корея, Филиппины — слева.', lamps: [[50, sgFl('g', 1, .5, 0, 4), 1.1]], spec: [{ c: 'g', t: 'fl lfl iso oc', P: [1, 15], d: [.15, 4], w: .95 }, { c: 'g', g: 'any', P: [3, 15], w: .95 }] },
  { id: 'pref', cat: 'sea', ic: '🔀', name: 'Развилка фарватера', txt: 'Две вспышки + одна, красные или зелёные: проход делится, этот буй показывает главный.', lamps: [[50, 'r.5 -.7 r.5 -1.4 r.5 -4', 1.1]], spec: [{ c: 'rg', g: [2, 1], P: [5, 20] }] },
  { id: 'wreck', cat: 'sea', ic: '🚢', name: 'Свежее кораблекрушение', txt: 'Синий 1 с, темнота 0,5 с, жёлтый 1 с, темнота 0,5 с. Больше ни один морской знак синим не светит.', lamps: [[50, 'b1 -.5 y1 -.5', 1.2]], spec: [{ seq: ['b', 'y'], P: [2.5, 3.5] }] },
  { id: 'ship', cat: 'sea', ic: '🛥️', name: 'Ходовые огни судна', txt: 'Горят постоянно: красный — левый борт, зелёный — правый, белый — на мачте и сзади. Красный и зелёный вместе — судно идёт прямо на вас.', lamps: [[25, 'r1', .9], [75, 'g1', .9], [50, 'w1', 1]], spec: [{ c: 'rg', t: 'st', w: .9 }, { c: 'w', t: 'st', w: .6 }] },
  { id: 'hover', cat: 'sea', ic: '💨', name: 'Судно на воздушной подушке', txt: 'Жёлтый, очень часто — от 120 вспышек в минуту. Жёлтые мигалки бывают и у скоростных катеров.', lamps: [[50, 'y.2 -.22', 1]], spec: [{ c: 'y', t: 'fl iso', g: [1], rate: [115, 320], w: .75 }] },
  { id: 'sub', cat: 'sea', ic: '🌊', name: 'Подводная лодка на поверхности', txt: 'Оранжевый: три вспышки по одной в секунду, потом 3 секунды темноты (правило США).', lamps: [[50, 'y.5 -.5 y.5 -.5 y.5 -3.5', 1.1]], spec: [{ c: 'y', g: [3], P: [5.4, 6.6] }] },
  { id: 'vest', cat: 'sea', ic: '🦺', name: 'Огонёк спасжилета', txt: 'Белые вспышки 50–70 раз в минуту — возможно, человек за бортом. Запомните место и зовите спасателей (в море — 16-й канал УКВ).', lamps: [[50, sgFl('w', 1, .15, 0, 1), .9]], spec: [{ c: 'w', t: 'fl iso', g: [1], rate: [48, 72], d: [.02, .6], w: .85 }] },
  { id: 'storm1', cat: 'sea', ic: '🌦️', name: 'Штормовое предупреждение: внимание', txt: 'Оранжевый, 40 вспышек в минуту, на озёрах Альп: возможен сильный ветер.', lamps: [[50, 'y.6 -.9', 1.2]], spec: [{ c: 'y', t: 'fl iso', g: [1], rate: [37, 43], w: .9 }] },
  { id: 'storm2', cat: 'sea', ic: '⛈️', name: 'Штормовое предупреждение: шторм', txt: 'Оранжевый, 90 вспышек в минуту, на озёрах Альп: немедленно к берегу.', lamps: [[50, 'y.3 -.37', 1.2]], spec: [{ c: 'y', t: 'fl iso', g: [1], rate: [84, 96], w: .9 }] },
  // ---- дорога ----
  { id: 'blue', cat: 'road', ic: '🚒', name: 'Синий: пожарные, скорая, полиция', txt: 'Россия и почти вся Европа: у пожарных, скорой и полиции маячок одинаково синий, отличить по цвету нельзя. Обычно 2–5 вспышек в секунду, часто пачками.',
    lamps: [[35, sgFl('b', 2, .06, .12, .5), 1.2], [65, '-.25 b.06 -.06 b.06 -.07', 1.2]], spec: [{ c: 'b', rate: [50, 700], t: 'fl iso' }, { c: 'b', g: 'any', P: [.2, 2] }] },
  { id: 'redblue', cat: 'road', ic: '🚓', name: 'Красный и синий: полиция', txt: 'США, Канада, Австралия, Новая Зеландия, Китай; в России — ГИБДД и сопровождение. Цвета по очереди.', lamps: [[35, 'r.1 -.1 r.1 -.5', 1.2], [65, '-.4 b.1 -.1 b.1 -.1', 1.2]], spec: [{ seq: ['r', 'b'] }, { seq: ['r', 'r', 'b', 'b'] }] },
  { id: 'redcar', cat: 'road', ic: '🚑', name: 'Красный: пожарные и скорая', txt: 'Япония — полиция, пожарные и скорая; Новая Зеландия и Канада — пожарные. В США цвета решает каждый штат: чаще красный и белый.', lamps: [[35, 'r.12 -.38', 1.2], [65, '-.25 r.12 -.13', 1.2]], spec: [{ c: 'r', t: 'fl iso', rate: [65, 400], d: [.02, .4], w: .9 }, { c: 'r', g: 'any', P: [.2, 2], w: .9 }, { seq: ['r', 'w'] }] },
  { id: 'amber', cat: 'road', ic: '🚧', name: 'Жёлтый маячок', txt: 'Дорожные работы, эвакуатор, снегоуборщик, негабарит. Преимущества не даёт, просто «осторожно».', lamps: [[50, 'y.15 -.3', 1.2]], spec: [{ c: 'y', t: 'fl iso', g: [1], rate: [62, 400], d: [.02, .5] }, { c: 'y', g: [2], P: [.3, 2] }] },
  { id: 'moon', cat: 'road', ic: '💰', name: 'Бело-лунный маячок', txt: 'Россия: инкассаторы и перевозка ценностей. Преимущества не даёт — это просьба о внимании полиции.', lamps: [[50, 'w.15 -.35', 1.2]], spec: [{ c: 'w', t: 'fl iso', g: [1], rate: [90, 400], d: [.02, .4], w: .8 }] },
  { id: 'greencar', cat: 'road', ic: '🩺', name: 'Зелёный маячок на машине', txt: 'Новая Зеландия — врач едет на вызов; Канада — добровольный пожарный; Германия и Австралия — штаб на месте происшествия; Япония — негабарит.', lamps: [[50, 'g.15 -.35', 1.2]], spec: [{ c: 'g', t: 'fl iso', g: [1], rate: [60, 400], d: [.02, .5], w: .85 }] },
  { id: 'turn', cat: 'road', ic: '↪️', name: 'Поворотник или аварийка', txt: 'Жёлтый, 60–120 раз в минуту, свет и темнота поровну.', lamps: [[25, 'y.35 -.35', 1], [75, 'y.35 -.35', 1]], spec: [{ c: 'y', t: 'iso fl', g: [1], rate: [58, 122], d: [.2, .6] }] },
  { id: 'brake', cat: 'road', ic: '🛑', name: 'Экстренное торможение', txt: 'Стоп-сигналы мигают 3–5 раз в секунду: машина впереди резко тормозит.', lamps: [[25, 'r.12 -.13', 1.1], [75, 'r.12 -.13', 1.1]], spec: [{ c: 'r', t: 'iso fl', g: [1], rate: [170, 310], d: [.05, .25] }] },
  { id: 'yelltl', cat: 'road', ic: '🚦', name: 'Мигающий жёлтый светофор', txt: 'Перекрёсток без регулировки: осторожно, по знакам. В США мигает 50–60 раз в минуту.', lamps: [[50, 'y.6 -.5', 1.2]], spec: [{ c: 'y', t: 'iso fl oc', g: [1], rate: [45, 64], d: [.3, .9], w: .95 }] },
  { id: 'rail', cat: 'road', ic: '🚂', name: 'Железнодорожный переезд закрыт', txt: 'Два красных фонаря мигают по очереди, каждый 35–65 раз в минуту (США). Ехать нельзя. Лунно-белый мигающий (Россия, Чехия, Словакия) — переезд открыт.',
    lamps: [[30, 'r.6 -.6', 1.2], [70, '-.6 r.6', 1.2]], spec: [{ c: 'r', t: 'iso', g: [1], rate: [33, 67], w: .95 }] },
  { id: 'bike', cat: 'road', ic: '🚲', name: 'Велосипед', txt: 'Сзади красный, спереди белый. Мигают чаще всего 1–4 раза в секунду — как настроит хозяин.', lamps: [[50, 'r.15 -.35', .8]], spec: [{ c: 'rw', t: 'fl iso', g: [1], rate: [60, 250], d: [.02, .4], w: .6 }] },
  // ---- помощь ----
  { id: 'sosm', cat: 'sos', ic: '🆘', name: 'SOS', txt: 'Три короткие, три длинные, три короткие. Просьба о помощи, понятная везде. Увидели — звоните 112.', lamps: [[50, 'w.2 -.2 w.2 -.2 w.2 -.2 w.6 -.2 w.6 -.2 w.6 -.2 w.2 -.2 w.2 -.2 w.2 -1.4', 1.3]], spec: [] },
  { id: 'alp', cat: 'sos', ic: '⛰️', name: 'Альпийский сигнал бедствия', txt: 'Шесть сигналов за минуту (каждые 10 с), минута тишины, и снова. Звоните 112.', lamps: [[50, sgFl('w', 1, .6, 0, 10), 1.3]], spec: [{ c: 'wry', t: 'fl lfl', g: [1], P: [9.2, 10.8], w: .75 }] },
  { id: 'alpr', cat: 'sos', ic: '🙋', name: 'Ответ «вас видят»', txt: 'Три сигнала за минуту (каждые 20 с) — так спасатели отвечают на альпийский сигнал.', lamps: [[50, sgFl('w', 1, .6, 0, 20), 1.3]], spec: [{ c: 'w', t: 'fl lfl', g: [1], P: [18.5, 21.5], w: .6 }] },
  { id: 'three', cat: 'sos', ic: '3️⃣', name: 'Три сигнала подряд', txt: 'Группы по три вспышки — просьба о помощи в горах и лесах Северной Америки.', lamps: [[50, sgFl('w', 3, .6, 1.2, 7), 1.3]], spec: [{ c: 'wry', g: [3], P: [4, 30], d: [.15, 2], w: .8 }] },
  { id: 'strobe60', cat: 'sos', ic: '🔦', name: 'Аварийный стробоскоп', txt: 'Яркая белая вспышка около 60 раз в минуту: в Северной Америке это сигнал бедствия. Увидели — звоните в службу спасения.', lamps: [[50, sgFl('w', 1, .08, 0, 1), 1.3]], spec: [{ c: 'w', t: 'fl', g: [1], rate: [50, 70], d: [.02, .3], w: .85 }] },
  // ---- природа ----
  { id: 'fly', cat: 'nat', ic: '🪲', name: 'Светлячок', txt: 'Обычный американский светлячок вспыхивает раз в 5–7 секунд, самка отвечает через 1–2 с. У каждого вида свой ритм.', lamps: [[45, 'g.6 -5.4', .7], [60, '-1.5 g.4 -4.1', .5]], spec: [{ c: 'gy', t: 'fl', g: [1], P: [4.6, 7.6], d: [.15, 1.2], w: .7 }] },
  { id: 'star', cat: 'nat', ic: '⭐', name: 'Звезда', txt: 'Дрожит и переливается без ритма — это воздух. Планета светит ровно.', lamps: [[50, 'w.3 -.05 w.2 -.04 w.5 -.06', .6]], spec: [{ c: 'w', t: 'st', w: .5 }] },
  { id: 'bolt', cat: 'nat', ic: '⚡', name: 'Молния', txt: 'Редкие белые или голубоватые вспышки без ритма, часто сериями.', lamps: [[50, 'w.06 -.1 w.1 -2.8', 1.5]], spec: [{ c: 'wb', t: 'irr', w: .8 }] },
];
for (const s of SIGNALS) s.lamps = s.lamps.map(([x, p, k]) => [x, sgPat(p), k]);

/* ===== разбор ритма ===== */
/* ряд яркости → вспышки: t — время кадров, с; y — яркость; floor — меньше этого не считаем сигналом */
function sgEvents(t, y, floor) {
  const n = y.length; if (n < 8) return { blink: false, ev: [], lo: 0, hi: 0, amp: 0 };
  const st = n > 1500 ? 3 : 1, m = Math.floor(n / st), q = new Float64Array(m); for (let i = 0; i < m; i++) q[i] = y[i * st]; q.sort(); // на длинной записи для порогов хватает каждого третьего кадра
  const lo = q[Math.floor(m * .03)]; let h1 = -1, h2 = -1, hi = -1; for (const v of y) { if (v > h1) { hi = h2; h2 = h1; h1 = v; } else if (v > h2) { hi = h2; h2 = v; } else if (v > hi) hi = v; }
  const dy = new Float64Array(m - 1); for (let i = 1; i < m; i++) dy[i - 1] = Math.abs(y[i * st] - y[i * st - 1]); dy.sort();
  const noise = dy[Math.floor(dy.length * .3)] * 2.2, need = Math.max(floor, 6 * noise), amp = hi - lo; // нижняя треть скачков — шум, верхняя — сами вспышки
  if (amp < need) return { blink: false, ev: [], lo, hi, amp };
  const on = lo + Math.max(.3 * amp, need * .45), off = lo + Math.max(.18 * amp, need * .28), ev = []; let i0 = -1;
  for (let i = 0; i < n; i++) {
    if (i0 < 0) { if (y[i] > on) i0 = i; }
    else if (y[i] < off) { const a = i0 ? (t[i0 - 1] + t[i0]) / 2 : t[0], b = (t[i - 1] + t[i]) / 2; ev.push({ s: a, d: b - a, i0, i1: i - 1, open: i0 === 0 }); i0 = -1; }
  }
  if (i0 >= 0) { const a = i0 ? (t[i0 - 1] + t[i0]) / 2 : t[0]; ev.push({ s: a, d: t[n - 1] - a, i0, i1: n - 1, open: true }); }
  // настоящие вспышки — это «темно» и «ярко», промежуточных кадров мало; у шума — наоборот
  let mid = 0, high = 0; for (const v of y) { if (v > lo + .6 * amp) high++; else if (v > lo + .2 * amp) mid++; }
  if (ev.length > 5 && mid > 2.5 * high) return { blink: false, ev: [], lo, hi, amp };
  return { blink: true, ev, lo, hi, amp };
}
/* повторяющийся рисунок: сколько вспышек в цикле и каков период; dt — точность времени, с */
function sgPattern(ev, dt) {
  const n = ev.length; if (n < 3) return null;
  const d = []; for (let i = 0; i + 1 < n; i++) d.push(ev[i + 1].s - ev[i].s);
  const med = median(d), big = d.filter(x => x > 2.3 * med).length, all = [];
  for (let k = 1; k <= Math.min(14, n - 2); k++) {
    if (k === 1 && big && (d.length < 16 || big > .06 * d.length)) continue; // большие паузы — это группы, а не ровный ряд (редкий пропуск прощаем)
    const P = []; for (let i = 0; i + k < n; i++) P.push(ev[i + k].s - ev[i].s);
    const Pm = median(P), tol = Math.max(2.2 * dt, .05 * Pm); let ok = 0;
    P.forEach((p, i) => {
      const a = ev[i], b = ev[i + k];
      let g = Math.abs(p - Pm) <= tol && a.c === b.c;
      if (g && !a.open && !b.open) g = Math.abs(a.d - b.d) <= Math.max(3.2 * dt, .4 * Math.max(a.d, b.d));
      if (g && k > 1 && i + k + 1 < n) g = Math.abs(d[i] - d[i + k]) <= Math.max(2.6 * dt, .14 * Math.max(d[i], d[i + k]));
      if (g) ok++;
    });
    if (P.length < (k === 1 ? (Pm > 6 ? 2 : 3) : Math.max(2, Math.min(3, k))) || ok / P.length < .75) continue;
    if (k > 1) { // цикл из одинаковых шагов и вспышек — просто ровный ряд, а не группа
      const gs = [], ds = [];
      for (let j = 0; j < k; j++) { const x = [], y = []; for (let i = j; i < n; i += k) { if (i < d.length) x.push(d[i]); if (!ev[i].open) y.push(ev[i].d); } if (x.length) gs.push(median(x)); if (y.length) ds.push(median(y)); }
      const same = v => v.length < 2 || Math.max(...v) - Math.min(...v) <= Math.max(3.4 * dt, .26 * Math.max(...v));
      if (same(gs) && (ds.length < 2 || Math.max(...ds) < 1.7 * Math.min(...ds) + 2 * dt) && new Set(ev.slice(0, k).map(e => e.c)).size === 1) continue;
    }
    all.push({ k, P: Pm, q: ok / P.length, n });
  }
  if (!all.length) return null;
  const mx = Math.max(...all.map(x => x.q)); return all.find(x => x.q >= mx - .1); // лучший рисунок, а из равных — самый короткий
}
/* вспышки → описание огня */
function sgDescribe(ev, dt) {
  if (ev.length > 3 && ev[0].open) ev = ev.slice(1); // начало первой вспышки не видели — время её неизвестно
  const closed = ev.filter(e => !e.open), pt = sgPattern(ev, dt);
  if (!pt) {
    if (ev.length < 2) return { t: 'one', ev };
    const d = []; for (let i = 0; i + 1 < ev.length; i++) d.push(ev[i + 1].s - ev[i].s);
    return { t: 'irr', n: ev.length, c: sgMain(ev), d: closed.length ? median(closed.map(e => e.d)) : 0, gaps: d };
  }
  const { k, P } = pt;
  // типичный цикл: усредняем по всем повторам, начало — после самой длинной паузы
  let best = 0, bg = -1;
  for (let j = 0; j < k; j++) { const gaps = []; for (let i = j; i + 1 < ev.length; i += k) gaps.push(ev[i + 1].s - ev[i].s); const m = gaps.length ? median(gaps) : 0; if (m > bg) { bg = m; best = j; } }
  const cyc = []; for (let j = 0; j < k; j++) {
    const idx = (best + 1 + j) % k, ds = [], gs = [], cs = [];
    for (let i = idx; i < ev.length; i += k) { if (!ev[i].open) ds.push(ev[i].d); if (i + 1 < ev.length) gs.push(ev[i + 1].s - ev[i].s); cs.push(ev[i]); }
    cyc.push({ d: ds.length ? median(ds) : dt, gap: gs.length ? median(gs) : P / k, c: sgMain(cs) });
  }
  const sum = cyc.reduce((a, e) => a + e.d, 0), duty = sum / P, cols = [...new Set(cyc.map(e => e.c))];
  const o = { P, k, q: pt.q, reps: pt.n / k, duty, rate: 60 * k / P, d: median(cyc.map(e => e.d)), c: cols.length === 1 ? cols[0] : sgMain(ev), cyc };
  if (cols.length > 1) o.seq = cyc.map(e => e.c);
  if (duty > .6 && cols.length === 1 && P > 1.2) { // чаще светит, чем темно: важны «затмения»
    const ec = []; for (let i = 0; i + 1 < ev.length; i++) ec.push({ s: ev[i].s + ev[i].d, d: ev[i + 1].s - ev[i].s - ev[i].d, c: ev[i].c, open: ev[i].open && i === 0 });
    const p2 = sgPattern(ec, dt); o.t = 'oc'; o.g = [p2 ? p2.k : k];
    return o;
  }
  // группы: паузы заметно длиннее самых коротких
  const mn = Math.min(...cyc.map(e => e.gap)); let g = [], c = 0;
  cyc.forEach(e => { c++; if (e.gap > 1.4 * mn) { g.push(c); c = 0; } }); if (c) g.push(c);
  if (k === 1) g = [1];
  const last = cyc[k - 1];
  if (k > 2 && last.d > 1.3 && last.d > 2.2 * median(cyc.slice(0, -1).map(e => e.d))) { o.plus = 1; g = [k - 1]; } // «+ длинная»
  o.g = g; o.gapIn = mn;
  o.t = k === 1 ? (duty >= .4 ? 'iso' : o.d >= 1.8 ? 'lfl' : 'fl') : (cyc.every(e => e.d >= 1.8) ? 'lfl' : 'fl');
  return o;
}
const sgMain = a => { const n = {}; a.forEach(e => n[e.c] = (n[e.c] || 0) + 1); return Object.keys(n).sort((x, y) => n[y] - n[x])[0] || 'w'; };

/* ===== подбор: на что похоже ===== */
const sgIn = (v, [a, b], soft = .13) => v >= a && v <= b ? 1 : Math.max(0, 1 - Math.min(Math.abs(v - a) / a, Math.abs(v - b) / b) / soft);
function sgSeq(a, b) { if (!a || !b) return false; const n = Math.max(a.length, b.length); if (a.length !== b.length) return false; for (let s = 0; s < n; s++) if (a.every((x, i) => x === b[(i + s) % n])) return true; return false; }
function sgScore(sp, o) {
  if (sp.t === 'st') return o.t === 'st' && sp.c.includes(o.c) ? .55 * (sp.w ?? 1) : 0; // ровный огонь почти ни о чём не говорит
  if (o.t === 'st' || o.t === 'one') return 0;
  if (sp.t === 'irr' || o.t === 'irr') return sp.t === 'irr' && o.t === 'irr' && sp.c.includes(o.c) ? .55 * (sp.w ?? 1) : 0;
  let s = 1, spec = 0;
  if (sp.seq) { if (!sgSeq(sp.seq, o.seq)) return 0; spec += .5; }
  else { if (o.seq || !sp.c.includes(o.c)) return 0; }
  if (sp.t && !sp.t.split(' ').includes(o.t)) return 0;
  if (sp.g === 'any') { if (!(o.g && (o.g.length > 1 || o.g[0] > 1))) return 0; }
  else if (sp.g) { if (!o.g || sp.g.join() !== o.g.join() || !!sp.plus !== !!o.plus) return 0; spec += sp.g[0] > 1 ? .35 : 0; }
  else if (!sp.seq && o.k > 1) return 0;
  for (const [key, soft] of [['P', .1], ['rate', .12], ['d', .8]]) if (sp[key]) { const f = sgIn(o[key], sp[key], soft); s *= key === 'd' ? .35 + .65 * f : f; spec += key === 'd' ? .06 : .4 / (1 + Math.log(sp[key][1] / sp[key][0])); }
  return s * (sp.w ?? 1) * (.5 + Math.min(.5, spec));
}
function sgMatch(o, where) {
  const r = [];
  for (const e of SIGNALS) { let b = 0; for (const sp of e.spec) b = Math.max(b, sgScore(sp, o)); if (b > 0) { if (where && where !== 'any') b *= e.cat === where || e.cat === 'sos' ? 1.25 : .45; r.push([b, e]); } }
  return r.sort((a, b) => b[0] - a[0]).filter(x => x[0] > .22);
}
/* морская запись: Fl(2) W 10s */
function sgIala(o) {
  if (!o.P || o.t === 'irr') return '';
  const r = 60 / (o.k > 1 ? o.gapIn || o.P : o.P), q = r >= 155 ? 'UQ' : r >= 79 ? 'VQ' : r >= 49 ? 'Q' : 'Fl', nm = { oc: 'Oc', iso: 'Iso', lfl: 'LFl' }[o.t] || q;
  const col = (o.seq ? [...new Set(o.seq)] : [o.c]).map(c => SG_COL[c][2]).join(''), g = o.g && (o.g.length > 1 || o.g[0] > 1) ? '(' + o.g.join('+') + ')' : '';
  if (o.seq) return `Al ${col} ${sgNum(o.P).replace(',', '.')}s`;
  return nm + g + (o.plus ? '+LFl' : '') + ' ' + col + (o.k === 1 && (nm === 'Q' || nm === 'VQ' || nm === 'UQ') ? '' : ' ' + (o.P < 10 ? +o.P.toFixed(1) : Math.round(o.P * 2) / 2) + 's');
}
const sgNum = (v, n = 1) => v.toFixed(n).replace('.', ',').replace(/,0+$/, '');
const sgPl = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
function sgText(o) {
  const C = c => SG_COL[c][1];
  if (o.t === 'st') return `${C(o.c)[0].toUpperCase() + C(o.c).slice(1)} огонь горит постоянно`;
  if (o.t === 'one') return 'Одна вспышка — жду следующую';
  if (o.t === 'irr') return `${C(o.c)[0].toUpperCase() + C(o.c).slice(1)} огонь мигает, ровного ритма пока нет (${o.n} ${sgPl(o.n, 'вспышка', 'вспышки', 'вспышек')})`;
  const every = `каждые ${sgNum(o.P, o.P < 10 ? 1 : 0)} с`, rate = `${Math.round(o.rate)} в минуту`;
  if (o.seq) return `Чередуются цвета: ${o.seq.map(C).join(' → ')}, цикл ${sgNum(o.P)} с`;
  const ad = C(o.c), A = ad[0].toUpperCase() + ad.slice(1);
  if (o.t === 'oc') return `${A}: горит и на мгновение гаснет${o.g[0] > 1 ? ' ' + o.g[0] + ' ' + sgPl(o.g[0], 'раз', 'раза', 'раз') : ''}, ${every}`;
  if (o.t === 'iso') return `${A}: свет и темнота поровну, ${o.rate > 20 ? rate : every}`;
  if (o.plus) return `${A}: ${o.g[0]} ${sgPl(o.g[0], 'вспышка', 'вспышки', 'вспышек')} и одна длинная, ${every}`;
  if (o.g && o.g.length > 1) return `${A}: вспышки группами ${o.g.join(' + ')}, ${every}`;
  if (o.g && o.g[0] > 1) return `${A}: ${o.g[0]} ${sgPl(o.g[o.g.length - 1], 'вспышка', 'вспышки', 'вспышек')} подряд, ${every}`;
  return `${A}: ${o.t === 'lfl' ? 'длинные' : 'одиночные'} вспышки, ${o.rate > 12 ? rate : every}${o.d < 1.5 ? ', по ' + sgNum(o.d, 2) + ' с' : ''}`;
}

/* ===== маяки мира (Wikidata, CC0) ===== */
const Lh = {
  db: null, geo: null,
  async load() { if (!this.db) try { this.db = await (await fetch('lighthouses.json')).json(); } catch { this.db = null; } return this.db; },
  dist(a, b, c, d) { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); },
  /* подходит ли «почерк» маяка к увиденному */
  fits(ch, o) {
    if (!o.P || o.t === 'irr') return false;
    const m = ch.match(/^([A-Za-z]+)(?:\(([^)]*)\))?(\+LFl)? ([WRGYB]+) ([\d.]+)$/); if (!m) return false;
    const P = +m[5], g = m[2] || '1', og = (o.g || [1]).join('+');
    if (m[1] === 'Mo' || (m[1] === 'Al') !== !!o.seq) return false;
    if (o.seq) return o.seq.every(c => m[4].includes(SG_COL[c][2])) && Math.abs(P - o.P) < Math.max(.3, .05 * P);
    const ty = { Fl: 'fl', FFl: 'fl', LFl: 'lfl', Oc: 'oc', Iso: 'iso', Q: 'fl', VQ: 'fl', UQ: 'fl', IQ: 'fl' }[m[1]];
    if (ty !== o.t && !(ty === 'lfl' && o.t === 'fl' && o.d > 1) && !(ty === 'fl' && o.t === 'lfl')) return false;
    return m[4].includes(SG_COL[o.c][2]) && g === og && !!m[3] === !!o.plus && Math.abs(P - o.P) < Math.max(.3, .04 * P);
  },
  find(o, max = 5) {
    if (!this.db) return [];
    let r = this.db.filter(x => this.fits(x[3], o));
    if (this.geo) r = r.map(x => [...x, this.dist(this.geo[0], this.geo[1], x[1], x[2])]).filter(x => x[5] < 90).sort((a, b) => a[5] - b[5]);
    else r = r.filter(x => x[0]).sort((a, b) => b[4] - a[4]);
    return r.slice(0, max);
  },
  near(km = 90) { return !this.db || !this.geo ? [] : this.db.map(x => [...x, this.dist(this.geo[0], this.geo[1], x[1], x[2])]).filter(x => x[5] < km).sort((a, b) => a[5] - b[5]).slice(0, 12); },
  text(ch) { const m = ch.match(/^([A-Za-z]+)(?:\(([^)]*)\))?(\+LFl)? ([WRGYB]+) ([\d.]+)$/); if (!m) return ch; const n = m[2] || '1', k = { R: 'красный', G: 'зелёный', W: 'белый', Y: 'жёлтый', B: 'синий' }, cols = [...m[4]].map(c => k[c]).join('/');
    const what = m[1] === 'Iso' ? 'свет и темнота поровну' : m[1] === 'Oc' ? 'гаснет' + (n !== '1' ? ' ' + n + (/^\d+$/.test(n) ? ' ' + sgPl(+n, 'раз', 'раза', 'раз') : '') : '') : m[1] === 'Mo' ? 'буква Морзе ' + n : (m[1] === 'LFl' ? 'длинных вспышек: ' : 'вспышек: ') + n; return `${cols}, ${what}, период ${m[5].replace('.', ',')} с`; },
};

/* ===== камера: цвет и яркость огня в рамке ===== */
const Ident = {
  cv: document.createElement('canvas'), x: null, smp: [], bg: null, sig: 3, big: 0, last: 0, obs: [], mode: 'cam', cost: 0, tap: [], tapOn: 0, tapCol: 'w', run: 0,
  reset() { this.smp = []; this.bg = null; this.sig = 3; this.big = 0; this.obs = []; this.tap = []; this.tapOn = 0; this.last = 0; },
  frame(t, v) {
    if (performance.now() < Rx.holdUntil) { if (this.smp.length) this.reset(); return; } // двигают рамку или зум — начинаем заново
    this.smp.push(this.measure(t / 1000, v));
    while (this.smp.length && this.smp[0].t < t / 1000 - 95) this.smp.shift();
  },
  measure(t, v) {
    const r = Rx.region(v), k = Math.min(1, 240 / Math.max(r.w, r.h)), W = Math.max(8, Math.round(r.w * k)), H = Math.max(8, Math.round(r.h * k));
    if (!this.x) this.x = this.cv.getContext('2d', { willReadFrequently: true });
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; this.x.imageSmoothingQuality = 'high'; }
    this.x.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, W, H);
    return this.pixels(t, this.x.getImageData(0, 0, W, H).data);
  },
  /* точки кадра → суммарная яркость огня и яркость по цветам */
  pixels(t, d) {
    const h = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)], n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { h[0][d[i]]++; h[1][d[i + 1]]++; h[2][d[i + 2]]++; }
    const med = h.map(a => { let s = 0, j = 0; while (j < 255 && (s += a[j]) < n / 2) j++; return j; });
    // темнота: самый тёмный фон за последнее время (иначе близкий огонь во всю рамку сам стал бы «фоном»)
    this.bg = this.bg ? this.bg.map((b, c) => Math.min(med[c], b + .06)) : [...med];
    const bg = this.bg, dev = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) dev[Math.min(255, Math.abs(Math.max(d[i], d[i + 1], d[i + 2]) - Math.max(med[0], med[1], med[2])))]++;
    let s = 0, mad = 0; while (mad < 255 && (s += dev[mad]) < n / 2) mad++;
    this.sig = Math.min(Math.max(1, 1.48 * mad), this.sig * 1.01 + .02);
    const thr = Math.max(Rx.far ? 10 : 16, 5.5 * this.sig), cls = [0, 0, 0, 0, 0]; let tot = 0, lit = 0;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i], G = d[i + 1], B = d[i + 2], r = R - bg[0], g = G - bg[1], b = B - bg[2], M = Math.max(r, g, b);
      if (M < thr) continue;
      lit++; tot += M;
      if (R > 249 && G > 249 && B > 249) { cls[4] += M * .25; continue; } // пересвет: цвет не виден, смотрим на ореол вокруг
      const m = Math.max(0, Math.min(r, g, b)), sat = (M - m) / M; let hue = 0;
      if (M > m) { if (M === r) hue = ((Math.max(0, g) - Math.max(0, b)) / (M - m) * 60 + 360) % 360; else if (M === g) hue = 120 + (Math.max(0, b) - Math.max(0, r)) / (M - m) * 60; else hue = 240 + (Math.max(0, r) - Math.max(0, g)) / (M - m) * 60; }
      const c = hue < 18 || hue >= 325 ? (sat > .34 ? 0 : 4) : hue < 68 ? (sat > .56 ? 1 : 4) : hue < 172 ? (sat > .3 ? 2 : 4) : hue < 300 ? (sat > .38 ? 3 : 4) : (r > b ? 0 : 3);
      cls[c] += M * (Math.max(R, G, B) > 245 ? .5 : 1);
    }
    // рамка целиком посветлела надолго — это изменилось освещение вокруг, а не зажёгся огонь
    if (lit > .6 * n) { if (!this.big) this.big = t; else if (t - this.big > 3) { this.bg = [...med]; this.big = 0; } } else this.big = 0;
    return { t, tot, cls };
  },
  /* кадры → список огней */
  analyse() {
    const S = this.smp, n = S.length; if (n < 20) return [];
    const t = S.map(x => x.t), dt = (t[n - 1] - t[0]) / (n - 1), floor = Rx.far ? 26 : 60, lights = [];
    const E = [0, 1, 2, 3, 4].map(c => ({ c, key: SG_KEYS[c], ...sgEvents(t, S.map(x => x.cls[c]), floor) }));
    const ref = Math.max(...E.map(e => e.lo)); // самый сильный ровный огонь: мелкая рябь рядом с ним — не мигание
    let B = E.filter(e => e.blink && e.ev.length && e.amp > .06 * ref); const mx = Math.max(0, ...B.map(e => e.amp));
    const over = (a, b) => { let k = 0; for (const x of a.ev) if (b.ev.some(y => x.s < y.s + y.d + dt && y.s < x.s + x.d + dt)) k++; return k / Math.max(1, a.ev.length); };
    // один и тот же огонь даёт отблески в соседних цветах: оставляем главный; у белой сердцевины с цветным ореолом цвет — по ореолу
    B.sort((a, b) => b.amp - a.amp); const keep = [];
    for (const e of B) {
      const same = keep.find(k => over(e, k) > .6);
      if (!same) { if (e.amp > .08 * mx) keep.push(e); continue; }
      if (same.key === 'w' && e.amp > .3 * same.amp && over(same, e) > .6) keep[keep.indexOf(same)] = e;
    }
    for (const e of keep) e.ev.forEach(x => x.c = e.key);
    if (keep.length > 1) {
      const all = keep.flatMap(e => e.ev).sort((a, b) => a.s - b.s), p = sgPattern(all, dt);
      if (p && p.k > 1 && new Set(all.map(e => e.c)).size > 1) { const o = sgDescribe(all, dt); if (o.seq && keep.every(e => o.seq.includes(e.key))) { lights.push({ ...o, ev: all }); keep.length = 0; } }
    }
    for (const e of keep) lights.push({ ...sgDescribe(e.ev, dt), ev: e.ev, amp: e.amp });
    // постоянные огни
    const base = E.map(e => e.lo), bm = Math.max(...base);
    if (bm > floor * 1.6) E.forEach(e => { if (e.lo > floor * 1.6 && e.lo > .12 * bm && !(e.blink && e.lo < .25 * e.amp)) lights.push({ t: 'st', c: e.key, amp: e.lo, ev: [] }); });
    return lights.sort((a, b) => (a.t === 'st') - (b.t === 'st') || (b.amp || 0) - (a.amp || 0));
  },
  analyseTap() {
    if (this.tap.length < 2) return this.tap.length ? [{ t: 'one', ev: this.tap }] : [];
    return [{ ...sgDescribe(this.tap, .09), ev: this.tap }]; // палец менее точен, чем камера
  },
  tick() {
    const now = performance.now(); if (now - this.last < (this.cost > 25 ? 900 : 400)) return; this.last = now; // на слабом телефоне считаем реже
    this.obs = this.mode === 'cam' ? this.analyse() : this.analyseTap();
    this.render(); this.cost = performance.now() - now;
  },
  render() {
    const o = this.obs, where = S.get('idWhere', 'any'), cam = this.mode === 'cam';
    const sec = cam ? (this.smp.length ? this.smp[this.smp.length - 1].t - this.smp[0].t : 0) : 0;
    const el = $('#idNow');
    if (!o.length) {
      el.innerHTML = cam ? (Rx.stream ? `Наведите рамку на огонь${sec > 4 ? ' — пока его не вижу. Попробуйте зум или «Далеко»' : ''}` : 'Включите камеру и наведите рамку на огонь') : 'Держите кнопку, пока огонь светит';
      $('#idOut').innerHTML = ''; this.sign(0); return;
    }
    el.innerHTML = o.slice(0, 4).map(x => `<div class="idl"><i style="background:${SG_COL[x.c || 'w'][0]}"></i><span>${sgText(x)}${sgIala(x) ? `<small>в морской записи: ${sgIala(x)}</small>` : ''}</span></div>`).join('');
    this.sign(o[0].t === 'st' ? 1 : 2);
    // направление полёта по бортовым огням
    let h = ''; const blink = o.filter(x => x.t !== 'st'), red = o.some(x => x.c === 'r' && x.t === 'st'), gr = o.some(x => x.c === 'g' && x.t === 'st');
    const planeish = blink.some(x => x.rate >= 36 && x.rate <= 110 && 'rw'.includes(x.c));
    if (planeish && (red || gr)) h += `<div class="idtip">Похоже на самолёт: видно ${red && gr ? 'оба бортовых огня — летит <b>на вас</b>' : red ? 'красный борт — летит <b>влево</b> от вас' : 'зелёный борт — летит <b>вправо</b> от вас'}.</div>`;
    // азбука Морзе
    const main = blink.find(x => x.ev && x.ev.length >= 5 && (x.t === 'irr' || x.k >= 4));
    if (main) {
      const seg = []; main.ev.forEach((e, i) => { seg.push({ s: 1, d: e.d * 1000 }); const q = main.ev[i + 1]; if (q) seg.push({ s: 0, d: Math.max(1, (q.s - e.s - e.d) * 1000) }); });
      const m = decodeSegs(seg, mLang, 200, true).text.trim(), letters = m.replace(/[^\p{L}\p{N}]/gu, '');
      if (letters.length >= 2 && !m.includes('?') && new Set(letters).size > 1 && !/^[ETIЕТИ ]+$/.test(m)) { const sos = /SOS|СОС/.test(m.replace(/\s/g, '')); h += `<div class="idtip${sos ? ' sos' : ''}">${sos ? '<b>Это SOS — просьба о помощи!</b> Звоните 112.' : `Может быть азбука Морзе: <b>${esc(m)}</b>`}</div>`; }
    }
    const seen = new Set(); let cards = [];
    for (const x of o.slice(0, 3)) for (const [sc, e] of sgMatch(x, where)) if (!seen.has(e.id)) { seen.add(e.id); cards.push([sc * (x.t === 'st' && blink.length ? .55 : 1) * (x.reps && x.reps < 2.2 ? .9 : 1), e, x]); }
    cards.sort((a, b) => b[0] - a[0]); const top = cards[0]?.[0] || 0; cards = cards.filter(c => c[0] > top * .45).slice(0, 6);
    h += cards.map(([sc, e, x]) => sgCard(e, sc > .68 ? 'очень похоже' : sc > .48 ? 'похоже' : 'возможно')).join('');
    const lx = blink.find(x => x.P >= 1.5);
    if (lx) {
      Lh.load();
      const L = Lh.find(lx); if (L.length) h += `<div class="idlh"><b>${Lh.geo ? 'Маяки рядом с таким почерком' : 'Известные маяки с таким почерком'}</b>${L.map(x => `<div>${esc(x[0] || 'Без названия')}<small>${esc(x[3])}s${x[5] !== undefined ? ' · ' + Math.round(x[5]) + ' км' : ''}</small></div>`).join('')}</div>`;
      else if (Lh.geo && Lh.db && (where === 'sea')) h += '<div class="idlh"><b>В радиусе 90 км маяка с таким почерком в базе нет</b></div>';
    }
    if (blink.some(x => x.t === 'irr' || x.t === 'one') || (cards.length === 0 && blink.length)) h += `<p class="dim">Смотрю дальше${cam ? ` (${Math.round(sec)} с)` : ''}: нужны 2–3 повтора. У маяков период бывает до минуты.</p>`;
    $('#idOut').innerHTML = h;
  },
  sign(q) { const el = $('#rxSig'); if (Rx.ident && el) { el.textContent = ['нет огня', 'горит ровно', 'мигает'][q]; el.dataset.q = q; } },
  /* лента последних 14 секунд */
  line() {
    const c = $('#idLine'), w = c.clientWidth, h = c.clientHeight; if (!w) return;
    const z = Math.min(2, devicePixelRatio || 1); if (c.width !== Math.round(w * z)) { c.width = Math.round(w * z); c.height = Math.round(h * z); }
    const x = c.getContext('2d'), cam = this.mode === 'cam', now = cam ? (this.smp.length ? this.smp[this.smp.length - 1].t : 0) : performance.now() / 1000, span = 14, px = t => (1 - (now - t) / span) * c.width;
    x.fillStyle = '#101017'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#ffffff14'; for (let s = 0; s < span; s += 2) x.fillRect(c.width * s / span, 0, 1, c.height);
    const rows = this.obs.filter(o => o.ev && (o.ev.length || o.t === 'st')).slice(0, 3), hh = c.height / Math.max(1, rows.length);
    rows.forEach((o, i) => {
      if (o.t === 'st') { x.fillStyle = SG_COL[o.c][0]; x.globalAlpha = .55; x.fillRect(0, i * hh + hh * .38, c.width, hh * .24); x.globalAlpha = 1; return; }
      for (const e of o.ev) { const a = px(e.s), b = px(e.s + e.d); if (b < 0) continue; x.fillStyle = SG_COL[e.c || 'w'][0]; x.fillRect(a, i * hh + hh * .15, Math.max(2, b - a), hh * .7); }
    });
    if (!cam && this.tapOn) { x.fillStyle = SG_COL[this.tapCol][0]; const a = px(this.tapOn); x.fillRect(a, c.height * .15, c.width - a, c.height * .7); }
  }
};
Rx.ident = null;

/* ===== карточки сигналов ===== */
function sgCard(e, label) {
  return `<button class="sgc" data-sg="${e.id}"><span class="sgl" data-lamp="${e.id}">${e.lamps.map(([x, , k], i) => `<i data-i="${i}" style="left:${x}%;--k:${k}"></i>`).join('')}</span><span class="sgt"><b>${esc(e.name)}${label ? `<em>${label}</em>` : ''}</b><small>${esc(e.txt)}</small></span></button>`;
}
/* огоньки на карточках мигают по-настоящему */
function sgBlink(root) {
  const t = performance.now() / 1000;
  root.querySelectorAll('[data-lamp]').forEach(q => { const e = SIGNALS.find(s => s.id === q.dataset.lamp); if (!e) return; [...q.children].forEach((i, n) => { const c = sgAt(e.lamps[n][1], t) || ''; if (i.dataset.c !== c) { i.dataset.c = c; i.style.setProperty('--c', c ? SG_COL[c][0] : '#26262f'); i.classList.toggle('on', !!c); } }); });
}
/* сколько вспышек в секунду у сигнала */
const sgRate = e => { const p = e.lamps[0][1], T = p.reduce((a, x) => a + x[1], 0); return p.filter(x => x[0]).length > 1 || p.length > 1 ? p.filter(x => x[0]).length / T : 0; };
/* показать сигнал всем экраном */
function sgShow(e) {
  const pat = (e.show ? sgPat(e.show) : e.lamps[0][1]);
  Engine.start({ id: '_sig', name: e.name, noSpeed: true, screenOnly: true, f: (t, st, p, rt) => { const c = sgAt(pat, rt); return { l: c ? 1 : 0, c: c ? SG_COL[c][0] : '#000000' }; } }, { temp: true, target: 'screen', params: {}, speed: 1 });
}
function sgOpen(e) {
  const body = $('#dlgBody');
  body.innerHTML = `<h2>${esc(e.name)}</h2><span class="sgl big" data-lamp="${e.id}">${e.lamps.map(([x, , k], i) => `<i data-i="${i}" style="left:${x}%;--k:${k}"></i>`).join('')}</span><p>${esc(e.txt)}</p>
    <p class="dim">${SG_CATS[e.cat][0]} ${SG_CATS[e.cat][1]}</p><div class="row gap"><button class="btn ghost" data-a="x">Закрыть</button><button class="btn" data-a="show">Показать экраном</button></div>`;
  body.onclick = ev => { const a = ev.target.dataset.a; if (!a) return; hideDlg(null); if (a === 'show') guardFlash(sgRate(e), () => sgShow(e)); };
  showDlg(); sgWake();
}
document.addEventListener('click', ev => { const b = ev.target.closest('[data-sg]'); if (b) sgOpen(SIGNALS.find(s => s.id === b.dataset.sg)); });

/* ===== подвкладка «Что мигает» ===== */
seg($('#idMode'), [['cam', 'Камерой'], ['tap', 'Отстучать']], 'cam', v => {
  Ident.mode = v; Ident.reset(); $('#idCamBox').hidden = v !== 'cam'; $('#idTapBox').hidden = v !== 'tap';
  if (v === 'cam') Rx.start(); else Rx.stop();
  Ident.render();
});
seg($('#idWhere'), [['any', 'Не знаю'], ['sky', 'В небе'], ['sea', 'На воде'], ['road', 'У дороги']], S.get('idWhere', 'any'), v => { S.set('idWhere', v); Ident.last = 0; Ident.tick(); });
$('#idTapCols').innerHTML = [...SG_KEYS].map(c => `<button data-c="${c}" style="background:${SG_COL[c][0]}" class="${c === 'w' ? 'sel' : ''}" aria-label="${SG_COL[c][1]}"></button>`).join('');
$('#idTapCols').onclick = e => { const c = e.target.dataset.c; if (!c) return; Ident.tapCol = c; $('#idTapCols').querySelectorAll('button').forEach(b => b.classList.toggle('sel', b === e.target)); };
(() => {
  const pad = $('#idPad');
  const up = () => { if (!Ident.tapOn) return; const t = performance.now() / 1000; Ident.tap.push({ s: Ident.tapOn, d: t - Ident.tapOn, c: Ident.tapCol }); Ident.tapOn = 0; pad.classList.remove('on'); if (Ident.tap.length > 60) Ident.tap.shift(); Ident.last = 0; };
  pad.addEventListener('pointerdown', e => { e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch {} if (Ident.tapOn) return; Ident.tapOn = performance.now() / 1000; pad.classList.add('on'); navigator.vibrate?.(8); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => pad.addEventListener(n, up)); pad.addEventListener('contextmenu', e => e.preventDefault());
})();
$('#idReset').onclick = () => { Ident.reset(); Ident.render(); };
$('#idGeo').onclick = async () => {
  if (Lh.geo) { Lh.geo = null; $('#idGeo').textContent = 'Маяки рядом'; $('#idGeoList').innerHTML = ''; return; }
  if (!navigator.geolocation) { toast('Телефон не сообщает местоположение'); return; }
  $('#idGeo').textContent = 'Ищу…'; await Lh.load();
  navigator.geolocation.getCurrentPosition(p => {
    Lh.geo = [p.coords.latitude, p.coords.longitude]; $('#idGeo').textContent = 'Рядом ✓'; Ident.last = 0;
    const L = Lh.near(); $('#idGeoList').innerHTML = L.length ? `<div class="idlh"><b>Маяки в радиусе 90 км</b>${L.map(x => `<div>${esc(x[0] || 'Без названия')}<small>${esc(Lh.text(x[3]))} · ${Math.round(x[5])} км</small></div>`).join('')}</div>` : '<p class="dim">В радиусе 90 км маяков в базе нет.</p>';
  }, () => { $('#idGeo').textContent = 'Маяки рядом'; toast('Нет доступа к местоположению. Без него покажу только известные маяки'); }, { timeout: 12000, maximumAge: 600000 });
};

/* ===== справочник ===== */
function renderRef() {
  const q = ($('#refSearch').value || '').trim().toLowerCase();
  if (q) { const r = SIGNALS.filter(e => (e.name + ' ' + e.txt + ' ' + SG_CATS[e.cat][1]).toLowerCase().includes(q)); $('#refList').innerHTML = r.length ? r.map(e => sgCard(e)).join('') : '<p class="dim center">Ничего не найдено</p>'; return; }
  $('#refList').innerHTML = Object.entries(SG_CATS).map(([k, [ic, n]], i) => { const a = SIGNALS.filter(e => e.cat === k); return `<details class="fold" ${i === 0 ? 'open' : ''}><summary>${ic}&nbsp; ${n}<span>${a.length}</span></summary><div class="sgwrap">${a.map(e => sgCard(e)).join('')}</div></details>`; }).join('');
}
$('#refSearch').addEventListener('input', renderRef); renderRef();

/* ===== переключение подвкладок ===== */
{
  const prev = window.onMorseSub;
  window.onMorseSub = (v, listen = true) => {
    if (Rx.ident && v !== 'id') { Rx.ident = null; Rx.stop(); Ident.reset(); $('#rxStart').textContent = 'Включить приёмник'; }
    else if (v === 'id' && !Rx.ident) Rx.stop();
    prev(v, listen); sgWake();
    const tb = $('#mSub button.sel'), bar = $('#mSub'); if (tb) bar.scrollTo({ left: tb.offsetLeft - bar.offsetLeft - (bar.clientWidth - tb.offsetWidth) / 2, behavior: 'smooth' });
    if (v !== 'id') return;
    const cam = $('#cam'); $('#idCamSlot').appendChild(cam); cam.classList.remove('mini'); drawAim();
    Rx.ident = Ident; Rx.facing = 'environment'; Rx.applyView(); Ident.reset(); Ident.render(); $('#rxStart').textContent = 'Включить камеру';
    if (Ident.mode === 'cam') Rx.start();
  };
}
/* живые огоньки и лента — только когда их видно: не видно — цикл останавливается и не ест батарею */
let sgRaf = 0;
function sgLoop() {
  sgRaf = 0;
  const tab = $('#tab-morse').classList.contains('active'), id = tab && !$('#m-id').hidden, ref = tab && !$('#m-ref').hidden, dlg = !$('#dlg').hidden && $('#dlg [data-lamp]');
  if (id) { Ident.tick(); Ident.line(); sgBlink($('#m-id')); }
  if (ref) sgBlink($('#m-ref'));
  if (dlg) sgBlink($('#dlg'));
  if (id || ref || dlg) sgRaf = requestAnimationFrame(sgLoop);
}
function sgWake() { if (!sgRaf) sgRaf = requestAnimationFrame(sgLoop); }
