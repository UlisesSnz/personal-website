'use client';
import { motion } from 'framer-motion';

const Skills = ({ sections }) => {
  const categories = (sections ?? []).flatMap((section) => {
    if (!section?.title?.trim()) return [];

    const skills = (section.skills ?? []).filter((skill) => skill?.trim());
    return skills.length ? [{ ...section, skills }] : [];
  });

  if (!categories.length) return null;

  return (
    <div className="mt-64 space-y-24 md:mt-32 md:space-y-16">
      {categories.map(({ _key, title, skills }) => (
        <section key={_key}>
          <h2 className="site-title font-bold text-8xl md:text-6xl xs:text-4xl mb-16 w-full text-center [overflow-wrap:anywhere]">
            {title}
          </h2>
          <ul className="flex flex-wrap mt-8 justify-center">
            {skills.map((skill, id) => (
              <motion.li
                key={id}
                initial={{ opacity:0, y:200 }}
                whileInView={{ opacity:1, y:0, transition:{duration:0.5, ease:"easeInOut"} }}
                whileHover={{ scale:1.05, transition: { duration:0.2, ease:"easeOut" } }}
                viewport={{ once:true }}
                className="font-semibold inline-block min-w-0 max-w-full [overflow-wrap:anywhere] text-2xl xs:text-base sm:text-lg md:text-xl xs:py-2
                sm:py-3 lg:py-4 py-5 xs:px-4 sm:px-6 lg:px-8 px-12 border-2 border-solid border-dark dark:border-light
                rounded xs:mr-3 xs:mb-3 md:mr-4 md:mb-4 mr-6 mb-6 cursor-pointer dark:font-normal"
              >
                {skill}
              </motion.li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};

export default Skills;
