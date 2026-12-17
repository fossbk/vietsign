import Link from 'next/link';
import {DashboardLayout} from '@/shared/components/layout';
import {GroupLearningList} from '@/features/curriculum';
export default function Page(){return <DashboardLayout><div className="mx-auto max-w-5xl space-y-4 p-4"><Link href="/curriculum" className="inline-block font-medium underline hover:text-primary-600">← Về chương trình ký hiệu</Link><GroupLearningList/></div></DashboardLayout>;}
