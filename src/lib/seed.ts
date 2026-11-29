import { store } from './store';
import { CLINIC_PROFILE } from '../config/brand';

// Initializes only the clinic's profile settings on a fresh installation.
// All operational collections (patients, appointments, consultations, inventory,
// dispensing, accounting, staff, and users) start completely empty so the client
// can create their own admin account and enter real clinic data from day one.
export async function seedSampleData() {
  const settings = await store.list('settings');
  if (settings.some((s) => s.id === 'clinic')) return;

  await store.put('settings', 'clinic', {
    name: CLINIC_PROFILE.name,
    field: CLINIC_PROFILE.field,
    address: CLINIC_PROFILE.location,
    phone: CLINIC_PROFILE.phone,
    email: CLINIC_PROFILE.email,
    website: CLINIC_PROFILE.website,
    hours: CLINIC_PROFILE.hours,
  });
}
