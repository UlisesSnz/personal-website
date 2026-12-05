'use client';

import { motion } from 'framer-motion';
import { useTranslations } from 'next-intl';
import { Facebook, GithubIcon, InstagramIcon, LinkedinIcon } from '../Shared/Icons';

const socialLinks = [
    {
        href: 'https://github.com/UlisesSnz',
        label: 'visitGitHub',
        Icon: GithubIcon,
        className: 'w-6 mr-3',
        mobileClassName: 'w-6 mr-3 bg-light rounded-full dark:bg-dark sm:mr-1',
    },
    {
        href: 'https://www.linkedin.com/in/ulisessanchez',
        label: 'visitLinkedIn',
        Icon: LinkedinIcon,
        className: 'w-5 mx-3',
        mobileClassName: 'w-6 mx-3 sm:mx-1',
    },
    {
        href: 'https://www.facebook.com/profile.php?id=61571126927013&locale=es_LA',
        label: 'visitFacebook',
        Icon: Facebook,
        className: 'w-6 mx-3',
        mobileClassName: 'w-6 mx-3 text-light dark:text-dark sm:mx-1',
    },
    {
        href: 'https://www.instagram.com/ulises.sanchez.guzman/',
        label: 'visitInstagram',
        Icon: InstagramIcon,
        className: 'w-6 mx-3',
        mobileClassName: 'w-6 mx-3 text-light dark:text-dark sm:mx-1',
    },
];

const SocialLinks = ({ mobile = false }) => {
    const t = useTranslations('Navigation');

    return socialLinks.map(({ href, label, Icon, className, mobileClassName }) => (
        <motion.a
            key={label}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={mobile ? mobileClassName : className}
            aria-label={t(label)}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.9 }}
        >
            <Icon aria-hidden="true" />
        </motion.a>
    ));
};

export default SocialLinks;
