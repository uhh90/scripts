// ==UserScript==
// @name         LCEDIT Top 10 Fastest Growing (No Battle, 5s Random, 2x)
// @namespace    http://tampermonkey.net/
// @version      1.3
// @description  Top 10 Fastest Growing Channels on lcedit/top50, 5s random updates, 2x scale, compact header, larger left-aligned odometer
// @match        https://lcedit.com/top50*
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    // ==================================================================
    // CONFIG (2x scale)
    // ==================================================================
    const CONFIG = {
        UPDATE_INTERVAL_FAST_MS: 5000,   // Cập nhật số ngẫu nhiên mỗi 5s
        UPDATE_INTERVAL_SLOW_MS: 29500,  // Quét lại Top 10 mỗi ~30s
        TOP_GAINERS_LIMIT: 10,
        DISPLAY_GROUP_A_MS: 16000,
        DISPLAY_GROUP_B_MS: 15000,
        TRANSITION_MS: 1200,
        ODOMETER_FONT_SIZE_PX: 36,       // 18 * 2
        ODOMETER_DIGIT_HEIGHT_PX: 44,    // 22 * 2
        FLASH_UP_COLOR: '#309867',
        FLASH_DOWN_COLOR: '#9b2f3f',
        FLASH_BG_COLOR: '#8F00FF',
        FLASH_BG_DURATION: 500,
        FLASH_TEXT_DURATION: 1000,
        RANDOM_GAIN_MIN: 5,              // Cộng tối thiểu mỗi 5s
        RANDOM_GAIN_MAX: 120,            // Cộng tối đa mỗi 5s
        SPIKE_CHANCE: 0.12,              // 12% tỉ lệ spike mạnh
        SPIKE_MAX: 1500,
    };

    // ==================================================================
    // STATE
    // ==================================================================
    const state = {
        previousGainCounts: new Map(),
        randomDeltas: new Map(),         // Lưu phần cộng ngẫu nhiên theo từng kênh
        top10Container: null,
        top10List: null,
        currentGroup: 'A',
        intervals: [],
        top10CurrentCounts: new Map(),
        flashingCards: new Set(),
        transitionTimeout: null,
        currentTop10: [],
        allChannels: [],
    };

    // ==================================================================
    // SAFE UTILITIES
    // ==================================================================
    const safeParseInt = (val, fallback = 0) => {
        if (val == null || val === '') return fallback;
        const parsed = parseInt(val, 10);
        return Number.isNaN(parsed) ? fallback : parsed;
    };

    const formatNumberWithCommas = n => {
        return (n ?? 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    };

    const getRandomStep = () => {
        const base = CONFIG.RANDOM_GAIN_MIN + Math.floor(Math.random() * (CONFIG.RANDOM_GAIN_MAX - CONFIG.RANDOM_GAIN_MIN + 1));
        const spike = Math.random() < CONFIG.SPIKE_CHANCE ? Math.floor(Math.random() * CONFIG.SPIKE_MAX) : 0;
        return base + spike;
    };

    const getFireIcon = (gain) => {
        gain = safeParseInt(gain, 0);

        if (gain >= 100000) return 'https://media1.giphy.com/media/J49iia6yOc1OMbx0PS/giphy.gif';
        if (gain >= 50000)  return 'https://media1.giphy.com/media/FZ1vZtT6v4QPOUxVyf/giphy.gif';
        if (gain >= 20000)  return 'https://media.tenor.com/-VZqIkd0UOYAAAAM/fires.gif';
        if (gain >= 10000)  return 'https://media0.giphy.com/media/1xfojD0iKc7aEcLKFe/giphy.gif';
        if (gain >= 7500)   return 'https://media0.giphy.com/media/kFBgDf0tA4HwuC3mDM/giphy.gif';
        if (gain >= 5000)   return 'https://media4.giphy.com/media/TZ4T3v6RadxDcwZvaQ/giphy.gif';
        if (gain >= 3000)   return 'https://media4.giphy.com/media/gKTCMo79cZMvcxR4YZ/giphy.gif';
        if (gain >= 2000)   return 'https://media2.giphy.com/media/32NsR7devV4eplJRo6/giphy.gif';
        if (gain >= 1500)   return 'https://media2.giphy.com/media/TggCqYM9oW2aMP0qd1/giphy.gif';
        if (gain >= 1000)   return 'https://media1.giphy.com/media/4xNl0av01ubtRT4UZa/giphy.gif';
        if (gain >= 700)    return 'https://i.ibb.co/v6RPxWQt/Full-Bar.png';
        if (gain >= 500)    return 'https://i.ibb.co/gZDySDjc/Half-Bar.png';
        if (gain >= 100)    return null;
        if (gain >= 0)      return 'https://i.ibb.co/vSzYhQ8/IMG-9552.jpg';

        return 'https://media2.giphy.com/media/Zge31oiMe2VTrWeou8/giphy.gif';
    };

    // ==================================================================
    // STYLES
    // ==================================================================
    function initStyles() {
        const oldStyle = document.getElementById('top10-styles');
        if (oldStyle) oldStyle.remove();

        const style = document.createElement('style');
        style.id = 'top10-styles';
        style.textContent = `
            #top10-container {
                position: fixed;
                bottom: 16px;
                left: 50%;
                transform: translateX(-50%);
                padding: 8px 20px;
                border-radius: 16px;
                z-index: 1000;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                max-width: 99vw;
                width: auto;
                box-sizing: border-box;
                overflow: hidden;
            }
            #top10-title {
                font-weight: 800;
                color: #fff;
                font-size: 32px;
                margin: 0;
                padding: 0;
                line-height: 1.1;
                letter-spacing: 1px;
            }
            #top10-list {
                display: flex;
                gap: 0;
                justify-content: center;
                flex-wrap: nowrap;
                padding: 0;
                margin: 0;
                opacity: 1;
                filter: blur(0);
                transition: opacity ${CONFIG.TRANSITION_MS}ms, filter ${CONFIG.TRANSITION_MS}ms;
                box-sizing: border-box;
                width: 100%;
                overflow: hidden;
            }
            .top10-card {
                background: #2d0a5c;
                padding: 0;
                border-radius: 0;
                display: flex;
                align-items: center;
                gap: 0;
                overflow: hidden;
                flex: 1 1 0;
                min-width: 390px;
                max-width: 490px;
                height: 92px;
                box-shadow: 0 4px 20px rgba(0,0,0,.45);
            }
            @media (max-width: 1599px) { .top10-card { min-width: 340px; } }
            @media (max-width: 1199px) { .top10-card { min-width: 310px; } }
            @media (max-width: 900px)  { .top10-card { min-width: 270px; } }

            .top10-info {
                flex: 1;
                min-width: 0;
                padding: 0 12px 0 16px;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                justify-content: center;
                text-align: left;
            }
            .top10-name {
                font-weight: 700;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                width: 100%;
                color: #e0e0e0;
                font-size: 20px;
                line-height: 1.15;
                margin: 0 0 2px 0;
            }
            .top5-count-display {
                font-size: ${CONFIG.ODOMETER_FONT_SIZE_PX}px;
                height: ${CONFIG.ODOMETER_DIGIT_HEIGHT_PX}px;
                line-height: ${CONFIG.ODOMETER_DIGIT_HEIGHT_PX}px;
                overflow: hidden;
                letter-spacing: -0.04em;
                color: white;
                font-family: monospace;
                font-weight: 800;
                transition: color .3s;
                text-align: left;
            }
            #top10-container .odometer-digit {
                display: inline-block;
                width: .6em;
                height: ${CONFIG.ODOMETER_DIGIT_HEIGHT_PX}px;
                line-height: ${CONFIG.ODOMETER_DIGIT_HEIGHT_PX}px;
                overflow: hidden;
                position: relative;
                text-align: center;
            }
            #top10-container .odometer-digit-container {
                position: absolute;
                top: 0;
                left: 0;
                width: 100%;
                transition: transform .6s cubic-bezier(.22,.61,.36,1);
            }
            #top10-container .odometer-digit-container span {
                display: block;
                height: ${CONFIG.ODOMETER_DIGIT_HEIGHT_PX}px;
            }
            .flash-up { color: ${CONFIG.FLASH_UP_COLOR} !important; }
            .flash-down { color: ${CONFIG.FLASH_DOWN_COLOR} !important; }
            .flash-bg { animation: flashBg ${CONFIG.FLASH_BG_DURATION}ms ease-out; }
            @keyframes flashBg {
                0% { background-color: ${CONFIG.FLASH_BG_COLOR}; }
                100% { background: #2d0a5c; }
            }
            .fade-out {
                opacity: 0;
                filter: blur(12px) !important;
            }
            .fade-in {
                opacity: 1;
                filter: blur(0);
            }
        `;
        document.head.appendChild(style);
    }

    // ==================================================================
    // ODOMETER ANIMATION
    // ==================================================================
    function formatAndAnimateCount(el, newCount, id, cardElement) {
        if (!el || !id) return;

        newCount = safeParseInt(newCount, 0);
        const oldCount = state.top10CurrentCounts.get(id) ?? 0;
        const isUp = newCount > oldCount;
        const isDown = newCount < oldCount;

        state.top10CurrentCounts.set(id, newCount);

        const str = formatNumberWithCommas(newCount);
        const digits = str.split('').filter(c => c !== ',');

        if (el.children.length === 0 || el.dataset.fmtLen !== String(str.length)) {
            el.innerHTML = '';
            el.dataset.fmtLen = String(str.length);
            str.split('').forEach(ch => {
                if (ch === ',') {
                    const sep = document.createElement('span');
                    sep.textContent = ',';
                    el.appendChild(sep);
                } else {
                    const digit = document.createElement('span');
                    digit.className = 'odometer-digit';
                    const container = document.createElement('div');
                    container.className = 'odometer-digit-container';
                    for (let i = 0; i <= 9; i++) {
                        const span = document.createElement('span');
                        span.textContent = i;
                        container.appendChild(span);
                    }
                    digit.appendChild(container);
                    el.appendChild(digit);
                }
            });
        }

        const digitEls = el.querySelectorAll('.odometer-digit');
        const h = CONFIG.ODOMETER_DIGIT_HEIGHT_PX;

        let idx = 0;
        digitEls.forEach(d => {
            const container = d.querySelector('.odometer-digit-container');
            if (!container || idx >= digits.length) return;
            const target = safeParseInt(digits[idx++], 0);
            container.style.transform = `translateY(${-target * h}px)`;
        });

        if (isUp || isDown) {
            el.classList.remove('flash-up', 'flash-down');
            void el.offsetWidth;
            el.classList.add(isUp ? 'flash-up' : 'flash-down');
            setTimeout(() => el.classList.remove('flash-up', 'flash-down'), CONFIG.FLASH_TEXT_DURATION);
        }

        if ((isUp || isDown) && cardElement && !state.flashingCards.has(cardElement)) {
            state.flashingCards.add(cardElement);
            cardElement.classList.add('flash-bg');
            setTimeout(() => {
                cardElement.classList.remove('flash-bg');
                state.flashingCards.delete(cardElement);
            }, CONFIG.FLASH_BG_DURATION);
        }
    }

    // ==================================================================
    // CONTAINER & RENDER FUNCTIONS
    // ==================================================================
    function createTop10Container() {
        const old = document.getElementById('top10-container');
        if (old) old.remove();

        const c = document.createElement('div');
        c.id = 'top10-container';
        c.innerHTML = `
            <div id="top10-title">TOP 10 FASTEST GROWING CHANNELS</div>
            <div id="top10-list"></div>
        `;
        document.body.appendChild(c);

        state.top10Container = c;
        state.top10List = c.querySelector('#top10-list');

        initStyles();
        return c;
    }

    function renderGroup(gainers, start, end) {
        if (!state.top10List) createTop10Container();
        if (!state.top10List || !Array.isArray(gainers)) return;

        const list = state.top10List;
        const title = state.top10Container?.querySelector('#top10-title');
        if (title) title.textContent = 'TOP 10 FASTEST GROWING CHANNELS';

        list.classList.remove('fade-in');
        list.classList.add('fade-out');

        setTimeout(() => {
            list.innerHTML = '';

            gainers.slice(start, end).forEach(g => {
                if (!g?.id) return;

                const main = document.getElementById(g.id);
                const rank = main?.querySelector('.num_text')?.textContent?.trim() || g.rank || '?';

                const card = document.createElement('div');
                card.className = 'top10-card';

                const rankBox = document.createElement('div');
                rankBox.style.cssText = 'position:relative;width:72px;height:92px;flex-shrink:0;';

                const fire = getFireIcon(g.gain);
                let rankColor = '#fff';
                if (fire?.includes('Full-Bar.png')) rankColor = '#c26700';
                else if (fire?.includes('Half-Bar.png')) rankColor = '#82531D';

                if (fire) {
                    const img = document.createElement('img');
                    img.src = fire;
                    img.style.cssText = 'width:100%;height:100%;object-fit:cover;object-position:center;border-radius:0;';
                    img.onerror = () => (img.style.display = 'none');
                    rankBox.appendChild(img);

                    const txt = document.createElement('div');
                    txt.textContent = rank;
                    txt.style.cssText = `position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);color:${rankColor};font-weight:bold;font-size:26px;z-index:1;text-shadow:0 0 8px #000;`;
                    rankBox.appendChild(txt);
                } else {
                    rankBox.textContent = rank;
                    rankBox.style.cssText += 'font-weight:bold;font-size:32px;color:#fff;display:flex;align-items:center;justify-content:center;';
                }
                card.appendChild(rankBox);

                const avatar = document.createElement('img');
                avatar.src = main?.querySelector('img')?.src || 'https://lcedit.com/default.png';
                avatar.style.cssText = 'width:92px;height:92px;object-fit:cover;object-position:center;border-radius:0;flex-shrink:0;';
                avatar.onerror = () => (avatar.src = 'https://lcedit.com/default.png');
                card.appendChild(avatar);

                const info = document.createElement('div');
                info.className = 'top10-info';

                const name = document.createElement('div');
                name.className = 'top10-name';
                name.textContent = (g.name || 'UNKNOWN').toUpperCase();
                info.appendChild(name);

                const countBox = document.createElement('div');
                countBox.className = 'top5-count-display';
                countBox.dataset.channelId = g.id;
                info.appendChild(countBox);

                card.appendChild(info);
                list.appendChild(card);

                const displayCount = g.count + (state.randomDeltas.get(g.id) || 0);
                state.top10CurrentCounts.set(g.id, safeParseInt(displayCount, 0));
                formatAndAnimateCount(countBox, displayCount, g.id, card);
            });

            list.classList.remove('fade-out');
            list.classList.add('fade-in');
        }, CONFIG.TRANSITION_MS);
    }

    // ==================================================================
    // MAIN LOGIC
    // ==================================================================
    function fullRefresh() {
        const now = Date.now();
        const channels = [];

        document.querySelectorAll('.card').forEach(card => {
            if (!card?.id) return;

            const baseCount = safeParseInt(card.getAttribute('data-count'));
            const delta = state.randomDeltas.get(card.id) || 0;
            const totalCount = baseCount + delta;

            const prev = state.previousGainCounts.get(card.id) || { count: totalCount, timestamp: now, gain: 0 };
            const hrs = Math.max(0.001, (now - prev.timestamp) / (3600 * 1000));
            const diff = totalCount - prev.count;
            const gain = diff / hrs;

            state.previousGainCounts.set(card.id, { count: totalCount, timestamp: now, gain });

            const rank = card.querySelector('.num_text')?.textContent?.trim() || '?';
            const name = card.querySelector('.card_name, .name, h3, h2')?.textContent?.trim().toUpperCase() || 'UNKNOWN';

            channels.push({ id: card.id, count: baseCount, gain, rank, name });
        });

        state.allChannels = channels;

        const gainers = [...channels].sort((a, b) => b.gain - a.gain);
        const top10 = gainers.slice(0, CONFIG.TOP_GAINERS_LIMIT);
        state.currentTop10 = top10;

        if (state.transitionTimeout) clearTimeout(state.transitionTimeout);

        state.currentGroup = 'A';
        renderGroup(top10, 0, 5);

        state.transitionTimeout = setTimeout(() => {
            state.currentGroup = 'B';
            renderGroup(top10, 5, 10);

            state.transitionTimeout = setTimeout(() => {
                state.currentGroup = 'A';
                renderGroup(top10, 0, 5);
            }, CONFIG.DISPLAY_GROUP_B_MS);
        }, CONFIG.DISPLAY_GROUP_A_MS);
    }

    function updateOdometersRandom() {
        document.querySelectorAll('.card').forEach(card => {
            if (!card.id) return;

            const nextDelta = (state.randomDeltas.get(card.id) || 0) + getRandomStep();
            state.randomDeltas.set(card.id, nextDelta);

            const baseCount = safeParseInt(card.getAttribute('data-count'));
            const displayCount = baseCount + nextDelta;

            const odom = document.querySelector(`.top5-count-display[data-channel-id='${card.id}']`);
            const cardEl = odom?.closest('.top10-card');

            if (odom && cardEl) {
                formatAndAnimateCount(odom, displayCount, card.id, cardEl);
            }
        });
    }

    // ==================================================================
    // INIT & CLEANUP
    // ==================================================================
    function init() {
        state.intervals.forEach(clearInterval);
        state.intervals = [];
        if (state.transitionTimeout) clearTimeout(state.transitionTimeout);

        document.querySelectorAll('.card').forEach(card => {
            if (card.id) {
                const count = safeParseInt(card.getAttribute('data-count'));
                state.previousGainCounts.set(card.id, {
                    count,
                    timestamp: Date.now(),
                    gain: 0
                });
                state.randomDeltas.set(card.id, 0);
            }
        });

        createTop10Container();
        fullRefresh();

        state.intervals.push(setInterval(updateOdometersRandom, CONFIG.UPDATE_INTERVAL_FAST_MS));
        state.intervals.push(setInterval(fullRefresh, CONFIG.UPDATE_INTERVAL_SLOW_MS));
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
