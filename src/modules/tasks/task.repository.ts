export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE';
export interface Task {
  id: string;
  ownerId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}
export interface CreateTask {
  title: string;
  description?: string | null;
}
export interface UpdateTask {
  expectedVersion: number;
  title?: string;
  description?: string | null;
  status?: TaskStatus;
}
export interface ListTasks {
  limit: number;
  status?: TaskStatus;
  after?: { createdAt: Date; id: string };
}
export interface TaskRepository {
  createOwned(ownerId: string, input: CreateTask): Promise<Task>;
  findOwned(ownerId: string, id: string): Promise<Task | null>;
  listOwned(ownerId: string, query: ListTasks): Promise<Task[]>;
  updateOwned(ownerId: string, id: string, input: UpdateTask): Promise<Task>;
  deleteOwned(ownerId: string, id: string): Promise<boolean>;
}
