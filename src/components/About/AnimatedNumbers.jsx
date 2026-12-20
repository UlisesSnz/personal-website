'use client';
import { useEffect, useRef } from 'react';
import { useInView, useMotionValue, useSpring } from 'framer-motion';

const AnimatedNumbers = ({ value }) => {
    const ref = useRef(null);

    const motionValue = useMotionValue(0);
    const springValue = useSpring(motionValue, {duration: 3000});
    const isInView = useInView(ref, {once: true});

    useEffect(() => {
      isInView && motionValue.set(value);
    }, [isInView, value, motionValue]);
    
    useEffect(() => {
        return springValue.on("change", latest => {
            if(ref.current && latest.toFixed(0) <= value){
                ref.current.textContent = latest.toFixed(0);
            }
        })
      }, [springValue, value]);
      
    return <span ref={ref}>0</span>
}

export default AnimatedNumbers;
