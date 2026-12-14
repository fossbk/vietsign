"use client";
import {useParams} from 'next/navigation';import Link from 'next/link';import {DashboardLayout} from '@/shared/components/layout';import {AttemptGame} from '@/features/curriculum';
export default function MyAttemptPage(){const {attemptId}=useParams<{attemptId:string}>();return <DashboardLayout><div className="mx-auto max-w-5xl space-y-4 p-4"><Link href="/curriculum" className="inline-block font-medium underline hover:text-primary-600">← Về chương trình ký hiệu</Link><AttemptGame key={attemptId} activityCode={attemptId} initialAttemptId={attemptId}/></div></DashboardLayout>;}
