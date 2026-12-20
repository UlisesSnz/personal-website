'use client';
import { motion, useReducedMotion } from 'framer-motion';
import { useTranslations } from 'next-intl';

const SkillList = ({ skills, compact = false }) => {
  const reduceMotion = useReducedMotion();

  return (
    <ul className={`flex min-w-0 flex-wrap ${compact ? 'gap-3 sm:gap-2' : 'justify-center gap-6 md:gap-4 xs:gap-3'}`}>
      {skills.map((skill, id) => (
        <motion.li
          key={id}
          initial={reduceMotion ? false : { opacity: 0, y: compact ? 32 : 200 }}
          whileInView={{ opacity: 1, y: 0, transition: { duration: 0.5, ease: 'easeInOut' } }}
          whileHover={reduceMotion ? undefined : { scale: 1.05, transition: { duration: 0.2, ease: 'easeOut' } }}
          viewport={{ once: true }}
          className={`font-semibold inline-block min-w-0 max-w-full [overflow-wrap:anywhere] border-2 border-solid border-dark dark:border-light rounded dark:font-normal ${compact
            ? 'text-xl lg:text-lg sm:text-base px-6 py-3 sm:px-4 sm:py-2'
            : 'text-2xl md:text-xl sm:text-lg xs:text-base px-12 lg:px-8 sm:px-6 xs:px-4 py-5 lg:py-4 sm:py-3 xs:py-2'}`}
        >
          {skill}
        </motion.li>
      ))}
    </ul>
  );
};

const Skills = ({ sections }) => {
  const t = useTranslations('About');
  const categories = (sections ?? []).flatMap((section) => {
    if (!section?.title?.trim()) return [];

    const skills = (section.skills ?? []).filter((skill) => skill?.trim());
    return skills.length ? [{ ...section, skills }] : [];
  });

  if (!categories.length) return null;

  const singleCategory = categories.length === 1;

  return (
    <section aria-labelledby="skills-heading" className="mt-64 md:mt-32">
      <h2 id="skills-heading" className={`site-title font-bold text-8xl md:text-6xl xs:text-4xl w-full text-center [overflow-wrap:anywhere] ${singleCategory ? 'mb-16' : 'mb-16 md:mb-12'}`}>
        {singleCategory ? categories[0].title : t('skills')}
      </h2>

      {singleCategory ? (
        <SkillList skills={categories[0].skills} />
      ) : (
        <div className="mx-auto w-full max-w-6xl divide-y divide-dark/20 dark:divide-light/20">
          {categories.map(({ _key, title, skills }) => (
            <section key={_key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] items-center gap-8 py-7 first:pt-0 last:pb-0 md:grid-cols-1 md:gap-4 md:py-6 md:first:pt-0 md:last:pb-0">
              <h3 className="site-title min-w-0 font-semibold text-3xl lg:text-2xl sm:text-xl leading-snug [overflow-wrap:anywhere]">
                {title}
              </h3>
              <SkillList skills={skills} compact />
            </section>
          ))}
        </div>
      )}
    </section>
  );
};

export default Skills;
