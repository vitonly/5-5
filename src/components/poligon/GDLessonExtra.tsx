import Image from "next/image";
const figures: Record<string,[string,string]> = {"g-poster": ["poster", "Расположение названия, даты и призыва на учебной афише."], "g-video-story": ["timeline", "Различие времени исходного видео и смонтированного обзора."], "g-voice": ["timeline", "Исправление расхождения комментария и кадра."], "d-venue": ["venue", "Четырнадцать ПК: десять игровых, два резервных и два служебных."], "d-budget": ["budget", "Расходы, резерв и общая сумма учебного бюджета."]};
export function GDLessonExtra({lessonId}:{lessonId:string}) {
 const figure=figures[lessonId]; if(!figure)return null;
 return <figure className="mb-5"><Image src={`/poligon-gd/${figure[0]}.png`} width={1600} height={1000} alt={figure[1]} className="h-auto w-full rounded-xl"/><figcaption className="mt-2 text-sm">{figure[1]} Учебная схема, не снимок программы.</figcaption></figure>;
}
