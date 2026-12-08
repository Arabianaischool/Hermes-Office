export type Employee = { id: string; name: string; role: string; model: string | null; appearance: number; desk: number; status: 'unknown' | 'offline' | 'working' | 'error'; task: string | null; skills: string[] }
export type CameraMode = 'office' | 'top' | 'meeting' | 'lounge' | 'free' | 'employee'
