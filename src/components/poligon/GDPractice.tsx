"use client";
import { useEffect, useRef, useState } from "react";
import "./GDPractice.css";
import { GD_CASES, DECISIONS, DEFENSE_QUESTIONS, budget, duration, money, textMetrics, videoMeasurements, type GDCode } from "@/lib/poligon/gd-practice";

type Draft={caseIndex:number; fields:Record<string,string>; answers:Record<string,number>; question:number; checks:Record<string,boolean>};
const fresh=(caseIndex=0):Draft=>({caseIndex,fields:{},answers:{},question:0,checks:{}});
const inputClass="w-full rounded border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text)]";
export function GDPractice({module,userId,offline=false}:{module:GDCode;userId:string;offline?:boolean}) {
 const storageKey=`poligon-gd-v1:${userId}:${module}`;
 const [draft,setDraft]=useState<Draft>(()=>fresh());
 const [ready,setReady]=useState(false);
 const [storageError,setStorageError]=useState("");
 const [panel,setPanel]=useState("brief");
 const [checked,setChecked]=useState(false);
 const [videoStatus,setVideoStatus]=useState("");
 const [time,setTime]=useState(0);
 const [running,setRunning]=useState(false);
 const started=useRef(0);
 const accumulated=useRef(0);
 const videoGeneration=useRef(0);
 useEffect(()=>{
  setReady(false);
  try {
   const raw=localStorage.getItem(storageKey);
   const data=raw ? JSON.parse(raw):null;
   const fields=data?.fields && typeof data.fields==="object" ? Object.fromEntries(Object.entries(data.fields).filter(([,v])=>typeof v==="string")) : {};
   const answers=data?.answers && typeof data.answers==="object" ? Object.fromEntries(Object.entries(data.answers).filter(([,v])=>Number.isInteger(v))) : {};
   const checks=data?.checks && typeof data.checks==="object" ? Object.fromEntries(Object.entries(data.checks).filter(([,v])=>typeof v==="boolean")) : {};
   setDraft(data && Number.isInteger(data.caseIndex) && data.caseIndex>=0 && data.caseIndex<GD_CASES.length ? {caseIndex:data.caseIndex,fields:fields as Record<string,string>,answers:answers as Record<string,number>,checks:checks as Record<string,boolean>,question:Number.isInteger(data.question)&&data.question>=0&&data.question<DEFENSE_QUESTIONS.length?data.question:0}:fresh());
  } catch {setDraft(fresh());setStorageError("Браузер не разрешил восстановить черновик. Можно работать и скачать его вручную.");}
  setReady(true);
 },[storageKey]);
 useEffect(()=>{if(ready)try{localStorage.setItem(storageKey,JSON.stringify(draft));}catch{setStorageError("Автосохранение недоступно. Перед закрытием скачай черновик.");}},[draft,ready,storageKey]);
 useEffect(()=>{
  if(!running)return;
  const update=()=>setTime(accumulated.current+(Date.now()-started.current)/1000);
  const interval=window.setInterval(update,200); update();
  return()=>window.clearInterval(interval);
 },[running]);
 const c=GD_CASES[draft.caseIndex];
 const value=(key:string)=>draft.fields[key]??"";
 const field=(key:string,v:string)=>{setDraft(d=>({...d,fields:{...d.fields,[key]:v}}));setChecked(false);};
 const tabs=module==="g"?[["brief","Условие"],["post","Пост"],["release","Релиз"],["video","Видео"],["top","Топ-5"],["decisions","Найди ошибку"]]:[["brief","Условие"],["budget","Бюджет"],["slides","План слайдов"],["defense","Защита"],["decisions","Найди ошибку"]];
 const metrics=textMetrics(value("post"));
 const total=budget(c);
 const questions=DECISIONS[module];
 const offset=draft.caseIndex%questions.length;
 const activeQuestions=Array.from({length:4},(_,i)=>questions[(offset+i*2)%questions.length]);
 const download=()=>{
  const payload={module,case:c,savedAt:new Date().toISOString(),...draft,notice:"Учебный черновик. Официальные баллы не выставлялись. Файлы видео/изображений сюда не вложены."};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download=`Module-${module.toUpperCase()}-practice.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const newCase=()=>{
  if(!window.confirm("Скачать нужный черновик можно кнопкой рядом. Заменить текущие ответы новым вариантом?"))return;
  const next=(draft.caseIndex+1+Math.floor(Math.random()*(GD_CASES.length-1)))%GD_CASES.length;
  setDraft(fresh(next));setChecked(false);setVideoStatus("");videoGeneration.current++;setRunning(false);accumulated.current=0;setTime(0);
 };
 const textarea=(key:string,label:string,placeholder="")=><label className="gd-field block my-3"><span className="block font-medium mb-1">{label}</span><textarea rows={key==="post"?9:4} className={inputClass} value={value(key)} placeholder={placeholder} onChange={e=>field(key,e.target.value)}/></label>;
 const line=(key:string,label:string,placeholder="")=><label className="gd-field block my-3"><span className="block font-medium mb-1">{label}</span><input className={inputClass} value={value(key)} placeholder={placeholder} onChange={e=>field(key,e.target.value)}/></label>;
 const result=(ok:boolean,text:string)=><p className={`gd-result ${ok?"gd-pass":"gd-fail"}`}><strong>{ok?"Выполнено: ":"Исправь: "}</strong>{text}</p>;
 const manual=(key:string,text:string)=><label className="gd-check block my-3"><input type="checkbox" checked={!!draft.checks[key]} onChange={e=>setDraft(d=>({...d,checks:{...d.checks,[key]:e.target.checked}}))}/> {text}</label>;
 const lesson=(id:string)=>offline?`#${id}`:`/poligon/${module}/learn/${id}`;
 function inspectVideo(file?:File) {
  videoGeneration.current++;
  const generation=videoGeneration.current;
  if(!file){setVideoStatus("");return;}
  const url=URL.createObjectURL(file), video=document.createElement("video");
  let finished=false;
  const cleanup=()=>{if(finished)return;finished=true;clearTimeout(timeout);video.onloadedmetadata=null;video.onerror=null;video.removeAttribute("src");video.load();URL.revokeObjectURL(url);};
  const fail=()=>{if(finished)return;if(generation===videoGeneration.current)setVideoStatus("Браузер не прочитал свойства. Проверь файл проигрывателем и в «Свойства → Подробно». Неподдерживаемый браузером AVI не означает плохое видео.");cleanup();};
  const timeout=window.setTimeout(fail,15000);
  video.preload="metadata";
  video.onloadedmetadata=()=>{
   if(finished)return;
   const check=videoMeasurements(video.duration,video.videoWidth,video.videoHeight);
   if(generation===videoGeneration.current)setVideoStatus(`${file.name}: ${video.duration.toFixed(2)} с, ${video.videoWidth} × ${video.videoHeight}. Длительность: ${check.timeOK?"в пределах 5 минут":"не подтверждена / превышена"}. Размер кадра: ${check.sizeOK?"не ниже горизонтального 720p":"проверь: ниже 1280 × 720"}. Это проверка свойств, а не голоса, содержания или качества монтажа.`);
   cleanup();
  };video.onerror=fail;video.src=url;
 }
 if(!ready)return <p>Открываем учебный черновик…</p>;
 return <section data-gd="practice" className="surface-card my-5 p-4 space-y-4">
  <h2 className="text-xl font-semibold">Практика модуля {module==="g"?"Г":"Д"}</h2>
  <p>Тренажёр проверяет отдельные измеримые условия и объясняет ошибки. Дизайн, достоверность свободного текста, монтаж и защиту проверяет наставник. <strong>Автоматического обещания максимальных баллов здесь нет.</strong></p>
  <p className="text-sm">Черновик сохраняется только в этом браузере для текущего профиля. Он не отправляется наставнику и не попадает в «Мои попытки». Для сдачи настоящих файлов используй полный прогон ниже.</p>
  {storageError&&<p role="status">{storageError}</p>}
  <div className="gd-actions flex flex-wrap gap-2"><button type="button" onClick={newCase}>Другой вариант</button><button type="button" onClick={download}>Скачать черновик</button></div>
  <nav className="gd-tabs flex flex-wrap gap-2" aria-label="Разделы тренажёра">{tabs.map(([id,title])=><button type="button" key={id} aria-pressed={panel===id} onClick={()=>{setPanel(id);setChecked(false);}}>{title}</button>)}</nav>
  <p><strong>Текущий вариант: {c.title}.</strong> Все цифры условные; не подставляй их в реальные результаты.</p>
  {panel==="brief"&&<div>
   <p>PC · Dota 2 · 5 × 5 · выбывание · каждый матч BO1. Даты 20–21 марта 2027. Начало 20 марта в 10:00; регистрация до 18 марта, 18:00, через форму в закреплённой записи учебной группы; участие бесплатное. Место — учебная арена с названием варианта.</p>
   <ul><li>{c.teams} команд; {c.players} игроков; {c.matches} матчей.</li><li>Победитель {c.winner}, финалист {c.runner}; итог финала по картам 1:0. Два проигравших полуфиналиста делят третье место, их названия в этом кратком варианте не предоставлены: запроси полные итоги, а не выдумывай.</li><li>Игровое время {c.minutes} мин. Пик одновременных зрителей — {c.peak}. Уникальные зрители неизвестны.</li><li>Три инцидента, без пересечения: оборудование {c.incidents[0]}, ПО {c.incidents[1]}, сеть {c.incidents[2]} мин. Паузы не включены в игровое время.</li><li>Для Д: концепция арены на готовой площадке, 10 игровых + 2 резервных + судья + трансляция = 14 ПК. Партнёры и финансирование пока не подтверждены.</li></ul>
   <p>Задание: используй эти данные для упражнений. Для полного обзора нужен разрешённый исходный ролик от наставника; тренажёр не выдаёт придуманные события за просмотренное видео.</p>
  </div>}
  {panel==="post"&&<div>
   {textarea("post","Напиши весь пост, включая хештеги","Что за событие, где и когда, условия и как записаться?")}
   <p aria-live="polite">{metrics.count} / 1500 знаков с пробелами, переносами и хештегами. Хештегов: {metrics.tags.length}. Такой подсчёт учебный; методику на чемпионате уточни.</p>
   <button type="button" onClick={()=>setChecked(true)}>Проверить измеримые условия</button>
   {checked&&<div>{result(metrics.lengthOK,"Текст должен быть непустым и не длиннее 1500 знаков.")}{result(metrics.tagsOK,"Нужно 2–3 хештега вида #КубокПрофессионалов.")}{metrics.tags.length!==metrics.uniqueTags&&<p>Повторяются хештеги: лучше оставить разные осмысленные темы. Это рекомендация, не отдельный официальный штраф.</p>}<p>Программа не подтверждает факты и качество призыва. Проверь дату, формат и регистрацию по условию; покажи текст наставнику.</p></div>}
   {manual("poster","Я сделал визуал и проверил его читаемость; это моя отметка, не автоматическая проверка.")}
   <a href={lesson("g-post-text")}>Урок: пост-анонс</a>
  </div>}
  {panel==="release"&&<div>
   {textarea("headline","Заголовок")}{textarea("lead","Лид: главное в первом абзаце")}{textarea("body","Основная часть: итоги, цифры, инциденты, зрители")}{textarea("contacts","Контакт для СМИ: только предоставленный или явно учебный")}
   <button type="button" onClick={()=>setChecked(true)}>Проверить заполнение четырёх частей</button>
   {checked&&<div>{["headline","lead","body","contacts"].map((k,i)=><div key={k}>{result(!!value(k).trim(),["Заголовок","Лид","Основная часть","Контакты"][i]+": поле не должно быть пустым.")}</div>)}<p>Наличие текста в полях не доказывает полноту и грамотность. Наставник сверяет победителя, счёт, единицы измерения, призёров и источники. Отсутствующие факты запроси.</p></div>}
   <a href={lesson("g-release-facts")}>Урок: проверка фактов</a>
  </div>}
  {panel==="video"&&<div>
   <p>Можно выбрать готовый файл: он читается только на этом устройстве, не загружается на сервер. Браузер проверит длительность и размер кадра, если поддерживает формат.</p>
   <label>Готовый обзор <input type="file" accept=".mp4,.avi,video/mp4,video/x-msvideo" onChange={e=>inspectVideo(e.target.files?.[0])}/></label>
   <p role="status">{videoStatus}</p>
   {line("runtime","Или введи длительность вручную, мм:сс","03:20")}
   {line("width","Ширина кадра","1920")}{line("height","Высота кадра","1080")}
   <button type="button" onClick={()=>setChecked(true)}>Проверить введённые значения</button>
   {checked&&<div>{result(duration(value("runtime"))!==null&&(duration(value("runtime"))??0)>0&&(duration(value("runtime"))??999)>0&&(duration(value("runtime"))??999)<=300,"Длительность больше нуля и не больше 05:00; формат ввода мм:сс.")}{result(videoMeasurements(1,Number(value("width")),Number(value("height"))).sizeOK,"Для горизонтального 720p не меньше 1280 × 720.")}<p>Ручной ввод не является проверкой самого файла.</p></div>}
   {textarea("story","План: контекст → ключевые эпизоды → итог")}
   {manual("sound","Прослушал весь экспорт: голос понятен, нет шума и двойного звука.")}
   {manual("sync","Сравнил голос с кадром в каждом ключевом эпизоде.")}
   {manual("titles","Названия и счёт правильные, титры не закрывают действие.")}
   <a href={lesson("g-video-export")}>Урок: экспорт и проверка</a>
  </div>}
  {panel==="top"&&<div><p>Заполни пять разных эпизодов из предоставленной наставником записи: где найти → что произошло → почему важно. Пока записи нет, можно тренироваться на карточках, но это не готовый видеоанализ.</p>
   {[1,2,3,4,5].map(n=><div key={n}>{textarea(`top${n}`,`Момент №${n}`)}</div>)}
   <button type="button" onClick={()=>setChecked(true)}>Проверить заполнение</button>
   {checked&&<p>Заполнено {[1,2,3,4,5].filter(n=>value(`top${n}`).trim()).length} из 5. Различие эпизодов, соответствие кадрам и смысл подписей проверяются человеком.</p>}
   {manual("topvisual","Собрал читаемые карточки с изображениями и открыл итоговый PDF/JPG.")}
   <a href={lesson("g-top5")}>Урок: топ-5</a>
  </div>}
  {panel==="budget"&&<div>
   <p>Посчитай бюджет пилотного мероприятия на готовой площадке. Цены учебные. Резерв — {c.reserve}% от суммы расходов до резерва.</p>
   <ul>{c.costs.map(r=><li key={r.label}>{r.label}: {r.quantity} × {r.price.toLocaleString("ru-RU")} ₽</li>)}</ul>
   {line("base","Расходы до резерва, ₽")}{line("reserve","Резерв, ₽")}{line("total","Всего с резервом, ₽")}
   <button type="button" onClick={()=>setChecked(true)}>Проверить расчёт</button>
   {checked&&<div>{(["base","reserve","total"] as const).map(k=><div key={k}>{result(money(value(k))!==null&&Math.abs((money(value(k))??-1)-total[k])<0.005,`${k==="base"?"До резерва":k==="reserve"?"Резерв":"Всего"}: правильное значение ${total[k].toLocaleString("ru-RU")} ₽.`)}</div>)}<p>Резерв = сумма до резерва × {c.reserve}/100. Общая сумма = расходы + резерв. Не выдавай этот бюджет за стоимость открытия клуба с нуля.</p></div>}
   {textarea("funding","Кто финансирует проект и что ещё не согласовано?")}
   <a href={lesson("d-budget")}>Урок: бюджет и партнёры</a>
  </div>}
  {panel==="slides"&&<div>
   <p>Составь план настоящей презентации. Заполненные поля — только черновик; сайт не подтверждает наличие этих слайдов в PPTX.</p>
   {["Титул: тема и номер участника","Проблема и решение","Аудитория и польза","А: турнир и сетка","Б: ключевые показатели","Б → В: выводы и действия","В: схема и безопасность","Г: медиа-план и примеры","Бюджет и ограничения","Партнёры, команда и запуск","Три ИИ-визуала и их назначение","Итог и следующий шаг"].map((label,i)=><div key={label}>{textarea(`slide${i}`,`${i+1}. ${label}`)}</div>)}
   <button type="button" onClick={()=>setChecked(true)}>Проверить заполнение плана</button>
   {checked&&<p>Заполнено {Array.from({length:12},(_,i)=>value(`slide${i}`)).filter(s=>s.trim()).length} из 12 разделов учебного плана. На чемпионате требуется минимум 10 слайдов, а не обязательно наши 12. Проверку настоящего PPTX проводим отдельно.</p>}
   {manual("images","Три отдельных изображения сохранены в папку и полезно использованы.")}
   {manual("evidence","Для каждого важного вывода указал факт или ограничение.")}
  </div>}
  {panel==="defense"&&<div>
   <p>Репетируй вслух. Таймер не записывает голос и не оценивает уверенность. Лимит выступления — пять минут; вопросы тренируй отдельно до трёх минут.</p>
   <p className="gd-clock" aria-live="off">{Math.floor(time/60).toString().padStart(2,"0")}:{Math.floor(time%60).toString().padStart(2,"0")}</p>
   {time>300&&<p role="status">Пять минут превышены. Сократи повторы и повтори выступление.</p>}
   <button type="button" onClick={()=>{if(running){accumulated.current+= (Date.now()-started.current)/1000;setTime(accumulated.current);setRunning(false);}else{started.current=Date.now();setRunning(true);}}}>{running?"Пауза":"Начать / продолжить"}</button>
   <button type="button" onClick={()=>{setRunning(false);setTime(0);accumulated.current=0;}}>Сбросить таймер</button>
   <h3>Вопрос эксперта</h3><p><strong>{DEFENSE_QUESTIONS[draft.question][0]}</strong></p>
   {textarea("defenseAnswer","Сначала ответь сам")}
   <details><summary>Что должно быть в хорошем ответе</summary><p>{DEFENSE_QUESTIONS[draft.question][1]}</p><p>Проверь: ответ по существу → конкретное доказательство → честное ограничение. Уровень 3 оценивает эксперт, а не число слов в поле.</p></details>
   <button type="button" onClick={()=>setDraft(d=>({...d,question:(d.question+1+Math.floor(Math.random()*(DEFENSE_QUESTIONS.length-1)))%DEFENSE_QUESTIONS.length,fields:{...d.fields,defenseAnswer:""}}))}>Другой случайный вопрос</button>
   {textarea("mentor","Комментарий наставника: что верно, что исправить, на какой факт сослаться")}
  </div>}
  {panel==="decisions"&&<div>
   <p>В этом варианте четыре ситуации. Выбери решения, затем открой проверку. Это тренировочные вопросы, их результат не равен баллам чемпионата.</p>
   {activeQuestions.map(q=><fieldset key={q.id} className="my-4"><legend className="font-semibold">{q.question}</legend>{q.options.map((o,i)=><label className="block my-2" key={o}><input type="radio" name={q.id} checked={draft.answers[q.id]===i} onChange={()=>{setDraft(d=>({...d,answers:{...d.answers,[q.id]:i}}));setChecked(false);}}/> {o}</label>)}{checked&&<div>{result(draft.answers[q.id]===q.correct,q.why)}<a href={lesson(q.lesson)}>Вернуться к уроку</a></div>}</fieldset>)}
   <button type="button" onClick={()=>setChecked(true)}>Проверить решения</button>
   {checked&&<p>Верных решений: {activeQuestions.filter(q=>draft.answers[q.id]===q.correct).length} из {activeQuestions.length}. Повтори ошибки, затем реши другой вариант.</p>}
  </div>}
 </section>;
}
