'use client';
import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import Logo from './Logo';
import { MoonIcon, SunIcon } from '../Shared/Icons';
import { motion } from 'framer-motion';
import useThemeSwitcher from '../Hooks/useThemeSwitcher';
import CustomLink from './CustomLink';
import CustomMobileLink from './CustomMobileLink';
import SocialLinks from './SocialLinks';
import LanguageSwitcher from './LanguageSwitcher';
import NavbarCanary from './NavbarCanary';
import { mobileNavigationQuery } from './navigationViewport';

const Navbar = ({ chatMode = 'unavailable', englishEnabled = false, hideBug = false }) => {
    const t = useTranslations('Navigation');
    const [mode, setMode] = useThemeSwitcher();
    const [isOpen, setIsOpen] = useState(false);
    const desktopNavigation = useRef(null);
    const mobileMenu = useRef(null);
    const router = useRouter();

    const handleClick = useCallback(() => {
        setIsOpen(prevIsOpen => !prevIsOpen);
    }, []);

    useEffect(() => {
        if (!isOpen) return;

        const mobileViewport = window.matchMedia(mobileNavigationQuery);
        function closeOnDesktop({ matches }) {
            if (matches) return;

            const focused = document.activeElement;
            if (focused === document.body || mobileMenu.current?.contains(focused) || !focused?.getClientRects().length) {
                desktopNavigation.current?.querySelector('a[href]')?.focus({ preventScroll: true });
            }
            setIsOpen(false);
        }

        document.body.classList.add('overflow-y-hidden');
        mobileViewport.addEventListener('change', closeOnDesktop);
        return () => {
            mobileViewport.removeEventListener('change', closeOnDesktop);
            document.body.classList.remove('overflow-y-hidden');
        };
    }, [isOpen]);

    useEffect(() => {
        const handleHashChange = () => {
          if (window.location.hash) {
            router.push(window.location.pathname + window.location.hash);
          }
        };
        window.addEventListener('hashchange', handleHashChange);
        return () => {
          window.removeEventListener('hashchange', handleHashChange);
        };
    }, [router]);

    return (
        <header
            className="w-full px-32 py-8 font-medium flex items-center justify-between dark:text-light z-10 xl:px-12 lg:px-16 md:px-12 sm:px-8"
        >
            <div className="mr-10 md:mr-0">
                <Logo />
            </div>
            <div className="w-full flex justify-between items-center lg:hidden">
                <nav ref={desktopNavigation} className="xl:whitespace-nowrap xl:[&>a]:mx-2">
                    <CustomLink href="/" title={t('home')} className="mr-4" />
                    <CustomLink href="/contact" title={t('contact')} className="mx-4" />
                    <CustomLink href="/projects" title={t('projects')} className="mx-4" />
                    <CustomLink href="/blog" title={t('blog')} className="mx-4" />
                    <CustomLink href="/about" title={t('about')} className="ml-4" />
                </nav>
            
                <nav className="flex items-center justify-center flex-wrap">
                    <SocialLinks />

                    <span
                        aria-hidden="true"
                        className="mx-3 h-5 w-px shrink-0 bg-dark/30 dark:bg-light/30"
                    />

                    {englishEnabled && (
                        <Suspense fallback={null}>
                            <LanguageSwitcher />
                        </Suspense>
                    )}

                    <button
                        onClick={() => setMode(mode === 'light' ? 'dark' : 'light')}
                        aria-label={t('switchTheme', { mode: t(mode === 'light' ? 'dark' : 'light') })}
                        className={`ml-3 flex h-6 w-6 shrink-0 items-center justify-center rounded-full p-1
                                ${mode === 'light' ? 'bg-dark text-light' : 'bg-light text-dark'}
                        `}
                    >
                        {
                            mode === 'dark'
                            ? <SunIcon className={"fill-dark"} />
                            : <MoonIcon className={"fill-dark"} />
                        }
                    </button>

                </nav>
            </div>

            <div className={`ml-6 shrink-0 items-center gap-4 lg:ml-0 ${hideBug ? 'hidden lg:flex' : 'flex'}`}>
                {!hideBug && (
                    <NavbarCanary
                        chatMode={chatMode}
                        label={t('askBug')}
                        menuOpen={isOpen}
                        mode={mode}
                        onOpenPanel={() => setIsOpen(false)}
                    />
                )}
                <button
                    type="button"
                    className={`-mx-2 hidden h-10 w-10 flex-col items-center justify-center rounded-full text-dark dark:text-light lg:flex ${isOpen ? 'relative z-40 bg-light dark:bg-dark' : ''}`}
                    onClick={handleClick}
                    aria-expanded={isOpen}
                    aria-label={isOpen ? t('closeMenu') : t('openMenu')}
                >
                    <span className={`block h-0.5 w-6 rounded-sm bg-current transition-transform duration-300 ease-out ${isOpen ? 'rotate-45 translate-y-1' : '-translate-y-0.5'}`}></span>
                    <span className={`my-0.5 block h-0.5 w-6 rounded-sm bg-current transition-opacity duration-300 ease-out ${isOpen ? 'opacity-0' : 'opacity-100'}`}></span>
                    <span className={`block h-0.5 w-6 rounded-sm bg-current transition-transform duration-300 ease-out ${isOpen ? '-rotate-45 -translate-y-1' : 'translate-y-0.5'}`}></span>
                </button>
            </div>

            {isOpen && (<>
                <div
                    aria-hidden="true"
                    className="fixed inset-0 z-20 bg-dark/50 backdrop-blur-[2px]"
                    onClick={handleClick}
                />
                <motion.div
                    ref={mobileMenu}
                    initial={{scale:0, opacity:0, x: '-50%', y: '-50%'}}
                    animate={{scale:1, opacity:1}}
                    className="min-w-[80vw] flex flex-col justify-between z-30 items-center fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2
                    bg-dark/90 dark:bg-light/75 rounded-lg backdrop-blur-md py-12"
                >
                    <nav className="flex items-center flex-col justify-center">
                        <CustomMobileLink href="/" title={t('home')} toggle={handleClick} />
                        <CustomMobileLink href="/contact" title={t('contact')} toggle={handleClick} />
                        <CustomMobileLink href="/projects" title={t('projects')} toggle={handleClick} />
                        <CustomMobileLink href="/blog" title={t('blog')} toggle={handleClick} />
                        <CustomMobileLink href="/about" title={t('about')} toggle={handleClick} />
                    </nav>
                
                    <nav className="flex items-center justify-center flex-wrap mt-2">
                        <SocialLinks mobile />

                        <span
                            aria-hidden="true"
                            className="mx-3 h-5 w-px shrink-0 bg-light/40 dark:bg-dark/40 sm:mx-1"
                        />

                        {englishEnabled && (
                            <Suspense fallback={null}>
                                <LanguageSwitcher className="sm:mx-1 sm:h-7 sm:w-7" />
                            </Suspense>
                        )}

                        <button
                            onClick={() => setMode(mode === 'light' ? 'dark' : 'light')}
                            aria-label={t('switchTheme', { mode: t(mode === 'light' ? 'dark' : 'light') })}
                            className={`ml-3 sm:ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full p-1 sm:h-7 sm:w-7
                                ${mode === 'light' ? 'bg-dark text-light' : 'bg-light text-dark'}
                        `}
                        >
                            {
                                mode === 'dark'
                                ? <SunIcon className={"fill-dark"} />
                                : <MoonIcon className={"fill-dark"} />
                            }
                        </button>

                    </nav>
                </motion.div>

            </>)}
        </header>
    );
}

export default Navbar;
