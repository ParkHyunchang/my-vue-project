import http from "@/axios";

const path = (id) =>
  "/api/admin/company/tasks/" + encodeURIComponent(id) + "/delivery";
export const getCompanyDelivery = (id) =>
  http.get(path(id)).then((response) => response.data);
export const approveCompanyDelivery = (id, version) =>
  http
    .post(path(id), {
      version,
      target: "review-market",
      confirm: true,
    })
    .then((response) => response.data);
