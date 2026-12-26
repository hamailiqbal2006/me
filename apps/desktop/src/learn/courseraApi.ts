import { invoke } from '@tauri-apps/api/core';
import type { CourseraPlan, SaveCourseraBlockInput } from './courseraPlanner';
export const listCourseraPlan = () => invoke<CourseraPlan>('list_coursera_plan');
export const addCourseraCourse = (url: string, title: string) => invoke<void>('add_coursera_course', {url,title});
export const saveCourseraBlock = (input: SaveCourseraBlockInput) => invoke<void>('save_coursera_block',{input});
export const completeCourseraBlock = (id: number, completed: boolean) => invoke<void>('complete_coursera_block',{id,completed});
export const removeCourseraBlock = (id: number) => invoke<void>('remove_coursera_block',{id});
export const openCourseraLink = (url: string) => invoke<void>('open_coursera_link',{url});
