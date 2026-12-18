import React, { useState } from 'react';
import { Box } from 'lucide-react';

/**
 * Image with a safe fallback.
 *
 * Renders a neutral placeholder (same box dimensions as the image slot, so no
 * layout shift) when the source is missing or fails to load. Never shows the
 * browser broken-image icon.
 *
 * @param {object} props
 * @param {string} [props.src]
 * @param {string} props.alt
 * @param {string} [props.className]
 * @param {object} [props.style]
 * @param {number} [props.fallbackIconSize]
 */
const SafeImage = ({
    src,
    alt,
    className = '',
    style,
    fallbackIconSize = 32,
    ...rest
}) => {
    // Track which source failed, so a new valid source recovers automatically
    // without a setState-in-effect render cascade.
    const [failedSrc, setFailedSrc] = useState(null);
    const failed = !src || failedSrc === src;

    if (failed) {
        return (
            <div
                className={className}
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#18181b',
                    color: '#52525b',
                    ...style,
                }}
                role="img"
                aria-label={alt || 'Image unavailable'}
            >
                <Box size={fallbackIconSize} strokeWidth={1.5} aria-hidden="true" />
            </div>
        );
    }

    return (
        <img
            src={src}
            alt={alt}
            className={className}
            style={style}
            // Off-screen catalog images should not block first paint.
            loading="lazy"
            decoding="async"
            onError={() => setFailedSrc(src)}
            {...rest}
        />
    );
};

export default SafeImage;
