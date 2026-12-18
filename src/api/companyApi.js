import http from '@/axios';

const base = '/api/admin/company';
const data = response => response.data;
export const getRoutines = () => http.get(base + '/routines').then(data);
export const addRoutine = input => http.post(base + '/routines', input).then(data);
export const removeRoutine = id => http.delete(base + '/routines/' + id).then(data);
export const getCompany = () => http.get(base).then(data);
export const createTask = ({ title, brief }) => http.post(base + '/tasks', { title, brief }).then(data);
export const actOnTask = (id, { action, version, text, role }) =>
  http.post(base + '/tasks/' + id + '/actions', { action, version, text, role }).then(data);
