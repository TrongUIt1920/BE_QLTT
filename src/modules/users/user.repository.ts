import type { Identity } from '../../shared/principal.js';

export interface UserProfile {
  id: string;
  displayName: string | null;
  createdAt: Date;
}
export interface UserRepository {
  resolveIdentity(identity: Identity): Promise<UserProfile>;
  findById(id: string): Promise<UserProfile | null>;
}
