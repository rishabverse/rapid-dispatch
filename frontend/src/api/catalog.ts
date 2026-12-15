import type { Ambulance, Hospital, ListResponse } from '../types/api';
import type { AmbulanceStatus, AmbulanceType } from '../types/enums';
import { request } from './client';

export function listAmbulances(
  params: { status?: AmbulanceStatus; type?: AmbulanceType } = {},
  signal?: AbortSignal,
) {
  return request<ListResponse<Ambulance>>('/ambulances', { signal, query: params });
}

export function listHospitals(signal?: AbortSignal) {
  return request<ListResponse<Hospital>>('/hospitals', { signal });
}
