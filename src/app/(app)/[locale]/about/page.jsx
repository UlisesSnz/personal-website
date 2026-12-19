import AnimatedText from '@/components/Animations/AnimatedText';
import Layout from '@/components/Shared/Layout';
import Image from 'next/image';
import Skills from '@/components/About/Skills';
import Experience from '@/components/About/Experience';
import Education from '@/components/About/Education';
import AnimatedNumbers from '@/components/About/AnimatedNumbers';
import { getEducation, getJob, getProfile } from '@/sanity/sanity.query';
import { PortableText } from 'next-sanity';
import PortableTextComponents from '@/components/Shared/PortableTextComponents ';
import { getStaticPageMetadata } from '@/utils/seoMetadata';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import fallbackImage from '../../../../../public/images/profile/developer.png';

const DeveloperStatistics = ({ statistics, t, className }) => {
    const items = [
        { value: statistics?.programmingLanguagesLearned, label: t('programmingLanguages') },
        { value: statistics?.completedProjects, label: t('completedProjects') },
        { value: statistics?.technologiesLearned, label: t('technologies') },
    ];

    return (
        <div className={className}>
            {items.map(({ value, label }) => (
                <div key={label} className="flex min-w-0 max-w-full flex-col items-end justify-center xl:items-center">
                    <span className="inline-block text-[clamp(1.5rem,18cqh,4.5rem)] font-bold leading-none xl:text-7xl md:text-6xl sm:text-5xl xs:text-4xl">
                        <AnimatedNumbers value={value || 0} />+
                    </span>
                    <h2 className="break-words text-right text-[clamp(0.75rem,5cqh,1.125rem)] font-medium capitalize leading-snug text-dark/75 dark:text-light/75 xl:text-center xl:text-lg sm:text-base xs:text-sm">
                        {label}
                    </h2>
                </div>
            ))}
        </div>
    );
};

export async function generateMetadata({ params }) {
    const { locale } = await params;
    return getStaticPageMetadata('about', locale);
}

const about = async ({ params }) => {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations('About');
    const [profile, job, education] = await Promise.all([
        getProfile(locale),
        getJob(locale),
        getEducation(locale),
    ]);

    if (!profile) notFound();

    return (
        <main className="flex w-full flex-col items-center justify-center dark:text-light">
            <Layout className="pt-16">
                <AnimatedText text={t('title')} className="mb-16 lg:!text-7xl sm:!text-6xl xs:!text-4xl sm:mb-8" />
                    <>
                        <div className="flow-root w-full">
                            {/* Preserve the original five-column width and gap while the biography wraps. */}
                            <div className="float-right mb-6 ml-16 grid w-[calc(62.5%_-_1.5rem)] grid-cols-5 gap-16 xl:block xl:w-[calc(50%_-_2rem)] md:float-none md:mb-16 md:ml-0 md:w-full sm:mb-8">
                                <div className="relative col-span-3 rounded-2xl border-2 border-solid border-dark bg-light p-8 dark:border-light dark:bg-dark">
                                    <div className="absolute top-0 -right-3 -z-10 w-[102%] h-[calc(100%_+_min(3%,1.25rem))] rounded-[2rem] rounded-br-3xl bg-dark dark:bg-light" />
                                    <Image
                                        src={profile.profileImage?.image || fallbackImage}
                                        alt={profile.profileImage?.alt || profile.fullName || ''}
                                        className="w-full h-auto rounded-2xl"
                                        priority
                                        sizes="(max-width: 767px) 100vw, (max-width: 1279px) 50vw, 33vw"
                                        width={profile.profileImage?.imageWidth || 1200}
                                        height={profile.profileImage?.imageHeight || 675}
                                    />
                                </div>
                                <DeveloperStatistics
                                    statistics={profile.developerStatistic}
                                    t={t}
                                    className="col-span-2 flex min-h-0 flex-col items-end justify-between [container-type:size] xl:hidden"
                                />
                            </div>

                            <div className="w-[calc(75%_-_1rem)] [overflow-wrap:anywhere] xl:w-full">
                                <h2 className="mb-4 text-lg font-bold uppercase text-dark/75 dark:text-light/75">{t('biography')}</h2>
                                <div className="font-medium [&>div]:clear-right [&>figure]:clear-right [&_p]:[text-wrap:wrap] md:[&_p]:[text-wrap:balance]">
                                    <PortableText value={profile.fullBiography || []} components={PortableTextComponents} />
                                </div>
                            </div>

                            <DeveloperStatistics
                                statistics={profile.developerStatistic}
                                t={t}
                                className="clear-both hidden items-center justify-between gap-4 pt-16 xl:flex sm:gap-2 sm:pt-8"
                            />
                        </div>
                        <Skills skills={profile.skills} />
                    </>
                <Experience job={job} />
                <Education education={education} />
            </Layout>
        </main>
    )
}

export default about;
