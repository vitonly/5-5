export function canReadVChecklists(user: { id: string; role: string; poligonAccess?: boolean | null }) {
  return user.role === "ADMIN" || (user.role === "STUDENT" && user.poligonAccess === true &&
    user.id === process.env.POLIGON_V_CHECKLIST_STUDENT_ID);
}
