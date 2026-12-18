import http from '@/axios';

const base = '/api/admin/company';
const data = response => response.data;
export const getRoutines = () => http.get(base + '/routines').then(data);
export const addRoutine = input => http.post(base + '/routines', input).then(data);
export const removeRoutine = id => http.delete(base + '/routines/' + id).then(data);
export const getCompany = () => http.get(base).then(data);
export const getMaintenance = () => http.get(base + '/maintenance').then(data);
export const checkMaintenance = () => http.post(base + '/maintenance/recheck').then(data);
export const issueAction = (id, issueId, body) =>
  http.post(base + '/maintenance/tasks/' + id + '/issues/' + encodeURIComponent(issueId) + '/actions', body).then(data);
export const getIncidents = () => http.get(base + '/incidents').then(data);
export const dismissIncident = id => http.post(base + '/incidents/' + encodeURIComponent(id) + '/dismiss').then(data);
export const createTask = ({ title, brief }) => http.post(base + '/tasks', { title, brief }).then(data);
export const actOnTask = (id, { action, version, text, role }) =>
  http.post(base + '/tasks/' + id + '/actions', { action, version, text, role }).then(data);
