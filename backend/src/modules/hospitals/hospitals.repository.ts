import type { Queryable } from '../../db/transaction.js';
import type { Hospital } from '../../types/api.js';

interface HospitalRow {
  id: string;
  name: string;
  area: string | null;
  latitude: number;
  longitude: number;
}

const toHospital = (r: HospitalRow): Hospital => ({
  id: r.id,
  name: r.name,
  area: r.area,
  location: { latitude: r.latitude, longitude: r.longitude },
});

export async function listHospitals(db: Queryable): Promise<Hospital[]> {
  const { rows } = await db.query<HospitalRow>(
    'SELECT id, name, area, latitude, longitude FROM hospitals ORDER BY name',
  );
  return rows.map(toHospital);
}

export async function hospitalExists(db: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await db.query('SELECT 1 FROM hospitals WHERE id = $1', [id]);
  return (rowCount ?? 0) > 0;
}
