import http from "@/axios";
const path = (id) =>
  "/api/admin/company/tasks/" + encodeURIComponent(id) + "/build";
export const getCompanyBuild = (id) =>
  http.get(path(id)).then((response) => response.data);
export const actOnCompanyBuild = (id, input) =>
  http.post(path(id), input).then((response) => response.data);
