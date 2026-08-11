/* ==========================================================================
   LIVE WEATHER APP - SCRIPT.JS
   Vanilla JavaScript with Async/Await, API Integration, Realistic Mock Data,
   Farmer Location Feature, Browser Geolocation API & Dynamic UI Rendering
   ========================================================================== */

// === API CONFIG ===
const API_CONFIG = {
  // Set your OpenWeatherMap API key here, or leave empty to automatically run in Demo Mode
  API_KEY: localStorage.getItem('skyPulse_apiKey') || "",
  BASE_URL: "https://api.openweathermap.org/data/2.5",

  // Helper method to construct API URLs
  getWeatherUrl: (query, isCoords = false, lat = null, lon = null) => {
    if (isCoords) {
      return `${API_CONFIG.BASE_URL}/weather?lat=${lat}&lon=${lon}&units=metric&appid=${API_CONFIG.API_KEY}`;
    }
    return `${API_CONFIG.BASE_URL}/weather?q=${encodeURIComponent(query)}&units=metric&appid=${API_CONFIG.API_KEY}`;
  },
  getForecastUrl: (lat, lon) => {
    return `${API_CONFIG.BASE_URL}/forecast?lat=${lat}&lon=${lon}&units=metric&appid=${API_CONFIG.API_KEY}`;
  }
};

// Application State
const appState = {
  currentUnit: 'C', // 'C' for Celsius, 'F' for Fahrenheit
  activeData: null, // Stores the formatted weather payload
  isDemoMode: false,
  locationSource: 'Manual Search' // 'GPS Geolocation' | 'Manual Search' | 'Custom Coordinates'
};


// === API INTEGRATION ===

/**
 * Main entry point to fetch weather data by city name or coordinates.
 * Uses native fetch() with async/await and proper error handling.
 * Automatically falls back to realistic mock generator if no API key is provided.
 */
async function fetchWeatherData(query = "London", isCoords = false, lat = null, lon = null) {
  showLoading();
  hideError();

  // Check if a valid API Key is configured
  const hasApiKey = API_CONFIG.API_KEY && 
                    API_CONFIG.API_KEY.trim() !== "" && 
                    API_CONFIG.API_KEY !== "YOUR_API_KEY";

  if (hasApiKey) {
    try {
      appState.isDemoMode = false;
      updateModeBadge(false, "OpenWeather API");

      const weatherUrl = API_CONFIG.getWeatherUrl(query, isCoords, lat, lon);
      const response = await fetch(weatherUrl);

      if (!response.ok) {
        if (response.status === 404) {
          throw new Error(`Location "${query}" not found.`);
        } else if (response.status === 401) {
          throw new Error("Invalid API Key provided. Check your key in API settings.");
        } else {
          throw new Error(`HTTP Error ${response.status}: Failed to fetch weather data.`);
        }
      }

      const currentRaw = await response.json();
      
      // Fetch forecast for 5-day / hourly breakdown
      const forecastUrl = API_CONFIG.getForecastUrl(currentRaw.coord.lat, currentRaw.coord.lon);
      const forecastResp = await fetch(forecastUrl);
      const forecastRaw = forecastResp.ok ? await forecastResp.json() : null;

      const formattedData = formatOpenWeatherData(currentRaw, forecastRaw);
      appState.activeData = formattedData;
      renderAllUI(formattedData);
      return;
    } catch (error) {
      console.warn("⚠️ OpenWeatherMap API fetch error — switching to demo fallback:", error.message);
      showError(`API Error: ${error.message} (Switched to Demo Mode)`);
    } finally {
      hideLoading();
    }
  } else {
    // Console notice when running without an API key (dev/demo mode)
    console.log("⚠️ No API key found — running in demo mode (using mock data generator)");
  }

  // Fallback to Realistic Mock Data Generator
  appState.isDemoMode = true;
  updateModeBadge(true);

  const mockData = getMockWeatherData(query, isCoords, lat, lon);
  appState.activeData = mockData;
  renderAllUI(mockData);
  hideLoading();
}

/**
 * Fetches live weather & geocoding data from Open-Meteo API (Free, no API key required)
 */
async function fetchOpenMeteoData(query, isCoords, lat, lon) {
  let targetLat = lat;
  let targetLon = lon;
  let city = query;
  let country = "";

  // If not raw coordinates, geocode the city or village name
  if (!isCoords) {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`;
    const geoResp = await fetch(geoUrl);
    if (!geoResp.ok) throw new Error("Geocoding service unavailable.");
    const geoData = await geoResp.json();
    if (!geoData.results || geoData.results.length === 0) {
      throw new Error(`Location "${query}" not found.`);
    }
    const result = geoData.results[0];
    targetLat = result.latitude;
    targetLon = result.longitude;
    city = result.name;
    country = result.country_code || result.country || "";
  } else {
    // For coordinate inputs or GPS location, perform reverse geocoding for readable location name
    try {
      const revUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${targetLat}&longitude=${targetLon}&localityLanguage=en`;
      const revResp = await fetch(revUrl);
      if (revResp.ok) {
        const revData = await revResp.json();
        city = revData.locality || revData.city || revData.principalSubdivision || "Farm Location";
        country = revData.countryCode || "";
      }
    } catch (e) {
      city = query === "GPS Location" ? "My Field Location" : "Custom Farm Coords";
    }
  }

  // Fetch forecast data from Open-Meteo
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${targetLat}&longitude=${targetLon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto`;
  const weatherResp = await fetch(weatherUrl);
  if (!weatherResp.ok) throw new Error("Open-Meteo weather service error.");
  const wData = await weatherResp.json();

  const current = wData.current || {};
  const temp = Math.round(current.temperature_2m || 20);
  const feelsLike = Math.round(current.apparent_temperature || temp);
  const humidity = Math.round(current.relative_humidity_2m || 50);
  const windSpeed = Math.round(current.wind_speed_10m || 10);
  const weatherCode = current.weather_code || 0;
  const condition = mapWMOCodeToCondition(weatherCode);

  // Hourly breakdown
  const hourly = [];
  if (wData.hourly && wData.hourly.time) {
    const times = wData.hourly.time.slice(0, 8);
    const temps = wData.hourly.temperature_2m.slice(0, 8);
    const pops = wData.hourly.precipitation_probability ? wData.hourly.precipitation_probability.slice(0, 8) : [];
    const codes = wData.hourly.weather_code.slice(0, 8);

    times.forEach((tStr, idx) => {
      const date = new Date(tStr);
      const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      hourly.push({
        time: timeStr,
        temp: Math.round(temps[idx]),
        pop: Math.round(pops[idx] || 0),
        condition: mapWMOCodeToCondition(codes[idx])
      });
    });
  }

  // Daily 5-day forecast
  const daily = [];
  if (wData.daily && wData.daily.time) {
    const dTimes = wData.daily.time.slice(1, 6);
    const dMaxs = wData.daily.temperature_2m_max.slice(1, 6);
    const dMins = wData.daily.temperature_2m_min.slice(1, 6);
    const dCodes = wData.daily.weather_code.slice(1, 6);

    const daysOfWeek = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    dTimes.forEach((dtStr, idx) => {
      const date = new Date(dtStr);
      const dayName = daysOfWeek[date.getDay()];
      const dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      daily.push({
        day: dayName,
        date: dateStr,
        tempMax: Math.round(dMaxs[idx]),
        tempMin: Math.round(dMins[idx]),
        condition: mapWMOCodeToCondition(dCodes[idx])
      });
    });
  }

  const rainChance = hourly.length > 0 ? hourly[0].pop : Math.round(current.precipitation || 0);

  return {
    city: city,
    country: country,
    lat: targetLat,
    lon: targetLon,
    temp: temp,
    feelsLike: feelsLike,
    humidity: humidity,
    rainChance: rainChance,
    windSpeed: windSpeed,
    condition: condition,
    hourly: hourly,
    daily: daily
  };
}

/**
 * Maps Open-Meteo WMO weather codes to standard condition strings
 */
function mapWMOCodeToCondition(code) {
  if (code === 0) return "Clear";
  if ([1, 2, 3].includes(code)) return "Clouds";
  if ([45, 48].includes(code)) return "Fog";
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "Rain";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "Snow";
  if ([95, 96, 99].includes(code)) return "Thunderstorm";
  return "Clouds";
}


/**
 * Formats OpenWeatherMap REST API responses into standardized payload
 */
function formatOpenWeatherData(current, forecast) {
  const cityName = current.name;
  const country = current.sys.country;
  const mainCond = current.weather[0].main;
  const temp = Math.round(current.main.temp);
  const feelsLike = Math.round(current.main.feels_like);
  const humidity = current.main.humidity;
  const windSpeed = Math.round(current.wind.speed * 3.6); // m/s to km/h
  const latitude = current.coord ? current.coord.lat : 0;
  const longitude = current.coord ? current.coord.lon : 0;

  // Parse Hourly items from forecast list (first 8 slots)
  const hourly = [];
  if (forecast && forecast.list) {
    forecast.list.slice(0, 8).forEach(item => {
      const date = new Date(item.dt * 1000);
      const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      hourly.push({
        time: timeStr,
        temp: Math.round(item.main.temp),
        pop: Math.round((item.pop || 0) * 100),
        condition: item.weather[0].main
      });
    });
  }

  // Parse Daily Forecast items (aggregate by 24h slots)
  const daily = [];
  if (forecast && forecast.list) {
    const dailyMap = {};
    forecast.list.forEach(item => {
      const date = new Date(item.dt * 1000);
      const dayName = date.toLocaleDateString('en-US', { weekday: 'short' });
      const dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      
      if (!dailyMap[dayName]) {
        dailyMap[dayName] = {
          day: dayName,
          date: dateStr,
          tempMax: item.main.temp_max,
          tempMin: item.main.temp_min,
          condition: item.weather[0].main
        };
      } else {
        dailyMap[dayName].tempMax = Math.max(dailyMap[dayName].tempMax, item.main.temp_max);
        dailyMap[dayName].tempMin = Math.min(dailyMap[dayName].tempMin, item.main.temp_min);
      }
    });

    Object.values(dailyMap).slice(0, 5).forEach(d => {
      daily.push({
        day: d.day,
        date: d.date,
        tempMax: Math.round(d.tempMax),
        tempMin: Math.round(d.tempMin),
        condition: d.condition
      });
    });
  }

  return {
    city: cityName,
    country: country,
    lat: latitude,
    lon: longitude,
    temp: temp,
    feelsLike: feelsLike,
    humidity: humidity,
    rainChance: hourly.length > 0 ? hourly[0].pop : 15,
    windSpeed: windSpeed,
    condition: mainCond,
    hourly: hourly,
    daily: daily
  };
}


// === MOCK DATA ===

/**
 * Generates realistic, dynamic weather data based on city name or coordinates.
 */
function getMockWeatherData(query = "London", isCoords = false, passedLat = null, passedLon = null) {
  let hash = 0;
  const seedString = isCoords && passedLat ? `${passedLat}_${passedLon}` : query;
  for (let i = 0; i < seedString.length; i++) {
    hash = seedString.charCodeAt(i) + ((hash << 5) - hash);
  }
  const posHash = Math.abs(hash);

  // Define realistic weather presets
  const weatherTypes = [
    { condition: "Clear", baseTemp: 24, humidity: 45, rainChance: 5, wind: 12 },
    { condition: "Clouds", baseTemp: 18, humidity: 62, rainChance: 20, wind: 16 },
    { condition: "Rain", baseTemp: 14, humidity: 85, rainChance: 80, wind: 24 },
    { condition: "Thunderstorm", baseTemp: 21, humidity: 90, rainChance: 95, wind: 32 },
    { condition: "Snow", baseTemp: -2, humidity: 78, rainChance: 60, wind: 18 }
  ];

  const presetIndex = posHash % weatherTypes.length;
  const preset = weatherTypes[presetIndex];

  const tempVariance = (posHash % 7) - 3; // -3 to +3
  const currentTemp = preset.baseTemp + tempVariance;
  const feelsLike = currentTemp + (preset.condition === "Rain" ? -2 : 1);
  
  // Clean City Title
  let displayCity = "London";
  if (isCoords) {
    displayCity = query === "GPS Location" || query === "Your Location" ? "My Field Location" : "Custom Farm Coords";
  } else {
    displayCity = query.charAt(0).toUpperCase() + query.slice(1);
  }

  const countryCodes = ["GB", "IN", "US", "JP", "FR", "AU", "DE", "CA"];
  const country = countryCodes[posHash % countryCodes.length];

  // Coordinates calculation: use passed coords or derive realistic ones
  let latitude = 51.5074;
  let longitude = -0.1278;

  if (isCoords && passedLat !== null && passedLon !== null) {
    latitude = parseFloat(passedLat);
    longitude = parseFloat(passedLon);
  } else {
    // Generate deterministic lat/lon based on hash for non-coord searches
    latitude = parseFloat(((posHash % 140) - 70 + 0.3850).toFixed(4));
    longitude = parseFloat(((posHash % 360) - 180 + 0.4867).toFixed(4));
  }

  // Generate 8 Hourly slots
  const now = new Date();
  const hourly = [];
  for (let i = 0; i < 8; i++) {
    const slotTime = new Date(now.getTime() + (i * 2 * 60 * 60 * 1000));
    const timeStr = slotTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
    const hourTemp = currentTemp + Math.sin(i / 2) * 3;
    const hourRain = Math.min(100, Math.max(0, preset.rainChance + (Math.cos(i) * 20)));

    hourly.push({
      time: timeStr,
      temp: Math.round(hourTemp),
      pop: Math.round(hourRain),
      condition: preset.condition
    });
  }

  // Generate 5-Day Forecast
  const daysOfWeek = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const daily = [];
  for (let d = 1; d <= 5; d++) {
    const nextDay = new Date(now.getTime() + (d * 24 * 60 * 60 * 1000));
    const dayName = daysOfWeek[nextDay.getDay()];
    const dateStr = nextDay.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

    const dayPreset = weatherTypes[(presetIndex + d) % weatherTypes.length];
    const maxT = currentTemp + d + (posHash % 3);
    const minT = maxT - (6 + (posHash % 4));

    daily.push({
      day: dayName,
      date: dateStr,
      tempMax: Math.round(maxT),
      tempMin: Math.round(minT),
      condition: dayPreset.condition
    });
  }

  return {
    city: displayCity,
    country: country,
    lat: latitude,
    lon: longitude,
    temp: currentTemp,
    feelsLike: feelsLike,
    humidity: preset.humidity,
    rainChance: preset.rainChance,
    windSpeed: preset.wind,
    condition: preset.condition,
    hourly: hourly,
    daily: daily
  };
}


// === FARMER & GEOLOCATION LOGIC ===

/**
 * Format latitude and longitude values into readable strings with cardinal direction
 * e.g., 51.5074 -> "51.5074° N", -0.1278 -> "0.1278° W"
 */
function formatCoordinate(val, isLat) {
  if (val === null || val === undefined || isNaN(val)) return "--";
  const num = parseFloat(val);
  const absVal = Math.abs(num).toFixed(4);
  if (isLat) {
    return `${absVal}° ${num >= 0 ? 'N' : 'S'}`;
  } else {
    return `${absVal}° ${num >= 0 ? 'E' : 'W'}`;
  }
}

/**
 * Renders inline geolocation feedback status banner (loading, success, error)
 * Strictly avoids alert() popups as per requirement
 */
function showInlineGeoStatus(type, message) {
  const statusEl = document.getElementById("geolocation-status");
  const textEl = document.getElementById("geo-status-text");
  if (!statusEl || !textEl) return;

  statusEl.className = "geolocation-status"; // reset classes
  if (type === "loading") {
    statusEl.classList.add("loading");
  } else if (type === "success") {
    statusEl.classList.add("success");
  } else if (type === "error") {
    statusEl.classList.add("error");
  }

  textEl.textContent = message;
  statusEl.classList.remove("hidden");
}

function hideInlineGeoStatus() {
  const statusEl = document.getElementById("geolocation-status");
  if (statusEl) statusEl.classList.add("hidden");
}

/**
 * Executes Browser Geolocation API getCurrentPosition
 * Gracefully handles permission denied, timeout, and unsupported browsers inline
 */
function handleFarmerGeolocation() {
  if (!("geolocation" in navigator)) {
    showInlineGeoStatus("error", "Geolocation is not supported by your web browser. Please enter your village or city manually.");
    return;
  }

  showInlineGeoStatus("loading", "Detecting your current GPS coordinates...");

  const geoOptions = {
    enableHighAccuracy: true,
    timeout: 10000, // 10 second timeout
    maximumAge: 0
  };

  navigator.geolocation.getCurrentPosition(
    (position) => {
      const { latitude, longitude } = position.coords;
      appState.locationSource = "GPS Geolocation";
      
      const latStr = formatCoordinate(latitude, true);
      const lonStr = formatCoordinate(longitude, false);
      
      showInlineGeoStatus("success", `GPS location detected successfully! (${latStr}, ${lonStr})`);
      
      // Fetch weather for detected coordinates
      fetchWeatherData("GPS Location", true, latitude, longitude);
    },
    (error) => {
      let errorMsg = "";
      switch (error.code) {
        case error.PERMISSION_DENIED:
          errorMsg = "Location access was denied. Please allow location permissions in your browser or search manually.";
          break;
        case error.POSITION_UNAVAILABLE:
          errorMsg = "GPS location unavailable. Please check your signal or type your location manually.";
          break;
        case error.TIMEOUT:
          errorMsg = "Location request timed out. Please try again or type your location manually.";
          break;
        default:
          errorMsg = "Unable to retrieve your position. Please enter your location manually.";
          break;
      }
      console.warn("Geolocation error:", errorMsg);
      showInlineGeoStatus("error", errorMsg);
    },
    geoOptions
  );
}

/**
 * Updates the Highlighted "Selected Location" section with active location details & coordinates
 */
function updateSelectedLocationUI(data, source = appState.locationSource) {
  const nameEl = document.getElementById("selected-location-name");
  const countryEl = document.getElementById("selected-country-display");
  const latEl = document.getElementById("coord-lat-val");
  const lonEl = document.getElementById("coord-lon-val");
  const badgeEl = document.getElementById("location-source-badge");

  if (nameEl) nameEl.textContent = data.city || "Farm Location";
  if (countryEl) countryEl.textContent = data.country || "FIELD";

  if (latEl) latEl.textContent = formatCoordinate(data.lat, true);
  if (lonEl) lonEl.textContent = formatCoordinate(data.lon, false);

  if (badgeEl) {
    badgeEl.textContent = source;
    badgeEl.className = "source-badge";
    if (source.includes("GPS")) {
      badgeEl.classList.add("badge-gps");
    } else if (source.includes("Coord")) {
      badgeEl.classList.add("badge-coords");
    } else {
      badgeEl.classList.add("badge-manual");
    }
  }
}


// === UI RENDERING ===

/**
 * Main coordinator function to update all UI sections
 */
function renderAllUI(data) {
  if (!data) return;

  renderCurrentWeather(data);
  renderHourlyForecast(data.hourly);
  renderDailyForecast(data.daily);
  updateSelectedLocationUI(data);
  updateTheme(data.condition);
}

/**
 * Updates Hero Weather Card (Current metrics)
 */
function renderCurrentWeather(data) {
  const cityEl = document.getElementById("weather-city");
  const countryEl = document.getElementById("weather-country");
  const timeEl = document.getElementById("weather-time");
  const conditionTagEl = document.getElementById("weather-condition-tag");
  
  const currentTempEl = document.getElementById("current-temp");
  const currentUnitEl = document.getElementById("current-unit");
  const iconContainer = document.getElementById("weather-icon-container");

  const humidityEl = document.getElementById("metric-humidity");
  const rainEl = document.getElementById("metric-rain");
  const windEl = document.getElementById("metric-wind");
  const feelsEl = document.getElementById("metric-feels");

  if (cityEl) cityEl.textContent = data.city;
  if (countryEl) countryEl.textContent = data.country;
  
  const now = new Date();
  if (timeEl) {
    timeEl.textContent = `${now.toLocaleDateString('en-US', { weekday: 'long' })}, ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
  
  if (conditionTagEl) conditionTagEl.textContent = data.condition;

  const displayTemp = convertTemp(data.temp, appState.currentUnit);
  const displayFeels = convertTemp(data.feelsLike, appState.currentUnit);
  
  if (currentTempEl) currentTempEl.textContent = displayTemp;
  if (currentUnitEl) currentUnitEl.textContent = `°${appState.currentUnit}`;

  if (humidityEl) humidityEl.textContent = `${data.humidity}%`;
  if (rainEl) rainEl.textContent = `${data.rainChance}%`;
  if (windEl) {
    windEl.textContent = appState.currentUnit === 'F' 
      ? `${Math.round(data.windSpeed * 0.621371)} mph` 
      : `${data.windSpeed} km/h`;
  }
  if (feelsEl) feelsEl.textContent = `${displayFeels}°${appState.currentUnit}`;

  if (iconContainer) iconContainer.innerHTML = getWeatherSVGIcon(data.condition);
}

/**
 * Renders horizontal hourly scroll forecast
 */
function renderHourlyForecast(hourlyList) {
  const container = document.getElementById("hourly-forecast-container");
  if (!container || !hourlyList) return;

  container.innerHTML = hourlyList.map(item => {
    const tempVal = convertTemp(item.temp, appState.currentUnit);
    return `
      <div class="hourly-item">
        <span class="hourly-time">${item.time}</span>
        <div class="hourly-icon">${getWeatherSVGIcon(item.condition, false)}</div>
        <span class="hourly-temp">${tempVal}°</span>
        <div class="hourly-rain-bar-wrapper">
          <div class="hourly-rain-bar" style="width: ${item.pop}%;"></div>
        </div>
        <span class="hourly-rain-text">${item.pop}% rain</span>
      </div>
    `;
  }).join('');
}

/**
 * Renders 5-day extended forecast grid
 */
function renderDailyForecast(dailyList) {
  const container = document.getElementById("daily-forecast-container");
  if (!container || !dailyList) return;

  container.innerHTML = dailyList.map(item => {
    const maxT = convertTemp(item.tempMax, appState.currentUnit);
    const minT = convertTemp(item.tempMin, appState.currentUnit);
    
    return `
      <div class="daily-item">
        <div class="daily-day-group">
          <span class="daily-name">${item.day}</span>
          <span class="daily-date">${item.date}</span>
        </div>
        <div class="daily-condition-group">
          <div class="daily-icon">${getWeatherSVGIcon(item.condition, false)}</div>
          <span class="daily-condition-text">${item.condition}</span>
        </div>
        <div class="daily-temp-range">
          <span class="temp-max">${maxT}°</span>
          <span class="temp-min">${minT}°</span>
        </div>
      </div>
    `;
  }).join('');
}

/**
 * Temperature Unit Converter Helper (°C <-> °F)
 */
function convertTemp(tempInCelsius, targetUnit) {
  if (targetUnit === 'F') {
    return Math.round((tempInCelsius * 9 / 5) + 32);
  }
  return Math.round(tempInCelsius);
}

/**
 * Dynamic Body Theme Switcher based on weather condition
 */
function updateTheme(condition) {
  const body = document.body;
  body.className = ''; // Reset existing theme classes

  const condLower = condition.toLowerCase();
  if (condLower.includes('clear') || condLower.includes('sun')) {
    body.classList.add('theme-clear');
  } else if (condLower.includes('rain') || condLower.includes('drizzle')) {
    body.classList.add('theme-rain');
  } else if (condLower.includes('cloud')) {
    body.classList.add('theme-clouds');
  } else if (condLower.includes('snow') || condLower.includes('ice')) {
    body.classList.add('theme-snow');
  } else if (condLower.includes('thunder') || condLower.includes('storm')) {
    body.classList.add('theme-thunder');
  } else {
    body.classList.add('theme-clouds');
  }
}

/**
 * Updates header Mode Badge (Demo Mode vs Live REST API)
 */
function updateModeBadge(isDemo, labelText = null) {
  const badge = document.getElementById("mode-badge");
  const text = document.getElementById("badge-status-text");
  
  if (badge && text) {
    if (isDemo) {
      badge.className = "mode-badge demo";
      text.textContent = "Demo Mode";
    } else {
      badge.className = "mode-badge live";
      text.textContent = labelText || "Live API";
    }
  }
}

/**
 * Generates custom inline SVG weather icons
 */
function getWeatherSVGIcon(condition, isLarge = true) {
  const size = isLarge ? 80 : 28;
  const condLower = condition.toLowerCase();

  if (condLower.includes('clear') || condLower.includes('sun')) {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="5"/>
        <line x1="12" y1="1" x2="12" y2="3"/>
        <line x1="12" y1="21" x2="12" y2="23"/>
        <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/>
        <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
        <line x1="1" y1="12" x2="3" y2="12"/>
        <line x1="21" y1="12" x2="23" y2="12"/>
        <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/>
        <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
      </svg>`;
  } else if (condLower.includes('rain') || condLower.includes('drizzle')) {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M16 13v8M8 13v8M12 15v8"/>
        <path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"/>
      </svg>`;
  } else if (condLower.includes('snow')) {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="2" x2="12" y2="22"/>
        <line x1="2" y1="12" x2="22" y2="12"/>
        <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
        <line x1="4.93" y1="19.07" x2="19.07" y2="4.93"/>
      </svg>`;
  } else if (condLower.includes('thunder')) {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#c084fc" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M19 16.9A5 5 0 0 0 18 7h-1.26a8 8 0 1 0-11.62 9"/>
        <polyline points="13 11 9 17 15 17 11 23"/>
      </svg>`;
  } else {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>
      </svg>`;
  }
}

// UI Feedback Indicators
function showLoading() {
  const main = document.getElementById("main-content");
  if (main) main.style.opacity = "0.6";
}

function hideLoading() {
  const main = document.getElementById("main-content");
  if (main) main.style.opacity = "1";
}

function showError(msg) {
  const banner = document.getElementById("error-banner");
  const msgEl = document.getElementById("error-message");
  if (banner && msgEl) {
    msgEl.textContent = msg;
    banner.classList.remove("hidden");
  }
}

function hideError() {
  const banner = document.getElementById("error-banner");
  if (banner) banner.classList.add("hidden");
}


// === INIT & EVENT HANDLERS ===

document.addEventListener("DOMContentLoaded", () => {
  // 1. Header Search Form Listener
  const searchForm = document.getElementById("search-form");
  const cityInput = document.getElementById("city-input");

  if (searchForm) {
    searchForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const query = cityInput.value.trim();
      if (query) {
        appState.locationSource = "Manual Search";
        hideInlineGeoStatus();
        fetchWeatherData(query);
        cityInput.value = "";
      }
    });
  }

  // 2. Farmer Location Form Listener (Supports Village/City OR Raw Coordinates e.g., 17.3850, 78.4867)
  const farmerForm = document.getElementById("farmer-location-form");
  const farmerInput = document.getElementById("farmer-location-input");

  if (farmerForm && farmerInput) {
    farmerForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const rawInput = farmerInput.value.trim();
      if (!rawInput) return;

      hideInlineGeoStatus();

      // Check if input is latitude, longitude coordinates e.g., "17.3850, 78.4867" or "17.3850, -78.4867"
      const coordRegex = /^\s*(-?\d+(\.\d+)?)\s*,\s*(-?\d+(\.\d+)?)\s*$/;
      const match = rawInput.match(coordRegex);

      if (match) {
        const lat = parseFloat(match[1]);
        const lon = parseFloat(match[3]);

        if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
          appState.locationSource = "Custom Coordinates";
          showInlineGeoStatus("success", `Custom coordinates entered: ${formatCoordinate(lat, true)}, ${formatCoordinate(lon, false)}`);
          fetchWeatherData("Farm Coords", true, lat, lon);
        } else {
          showInlineGeoStatus("error", "Invalid coordinates range! Latitude must be between -90 & 90, Longitude between -180 & 180.");
        }
      } else {
        // Plain text city or village name
        appState.locationSource = "Manual Search";
        fetchWeatherData(rawInput);
      }
    });
  }

  // 3. "Use My Location" Buttons (both header button & dedicated farmer card button)
  const locationBtnHeader = document.getElementById("location-btn");
  const farmerLocationBtn = document.getElementById("farmer-use-location-btn");

  if (locationBtnHeader) {
    locationBtnHeader.addEventListener("click", handleFarmerGeolocation);
  }

  if (farmerLocationBtn) {
    farmerLocationBtn.addEventListener("click", handleFarmerGeolocation);
  }

  // 4. Quick Chips Buttons Handler
  const quickLocations = document.getElementById("quick-locations");
  if (quickLocations) {
    quickLocations.addEventListener("click", (e) => {
      if (e.target.classList.contains("chip-btn")) {
        const city = e.target.getAttribute("data-city");
        appState.locationSource = "Manual Search";
        hideInlineGeoStatus();
        fetchWeatherData(city);
      }
    });
  }

  // 5. Temperature Unit Toggle (°C / °F)
  const unitBtnC = document.getElementById("unit-c");
  const unitBtnF = document.getElementById("unit-f");

  function switchUnit(newUnit) {
    if (appState.currentUnit === newUnit) return;
    appState.currentUnit = newUnit;

    if (newUnit === 'C') {
      unitBtnC.classList.add("active");
      unitBtnF.classList.remove("active");
    } else {
      unitBtnF.classList.add("active");
      unitBtnC.classList.remove("active");
    }

    if (appState.activeData) {
      renderAllUI(appState.activeData);
    }
  }

  if (unitBtnC) unitBtnC.addEventListener("click", () => switchUnit('C'));
  if (unitBtnF) unitBtnF.addEventListener("click", () => switchUnit('F'));

  // 6. API Key Modal Controls
  const modeBadge = document.getElementById("mode-badge");
  const apiModal = document.getElementById("api-modal");
  const closeModalBtn = document.getElementById("close-modal");
  const saveKeyBtn = document.getElementById("save-key-btn");
  const clearKeyBtn = document.getElementById("clear-key-btn");
  const apiKeyInput = document.getElementById("api-key-input");
  const closeErrorBtn = document.getElementById("close-error");

  if (modeBadge && apiModal) {
    modeBadge.addEventListener("click", () => {
      apiKeyInput.value = API_CONFIG.API_KEY || "";
      apiModal.classList.remove("hidden");
    });
  }

  if (closeModalBtn) {
    closeModalBtn.addEventListener("click", () => {
      apiModal.classList.add("hidden");
    });
  }

  if (saveKeyBtn) {
    saveKeyBtn.addEventListener("click", () => {
      const keyVal = apiKeyInput.value.trim();
      API_CONFIG.API_KEY = keyVal;
      localStorage.setItem('skyPulse_apiKey', keyVal);
      apiModal.classList.add("hidden");
      
      const currentCity = appState.activeData ? appState.activeData.city : "London";
      fetchWeatherData(currentCity);
    });
  }

  if (clearKeyBtn) {
    clearKeyBtn.addEventListener("click", () => {
      API_CONFIG.API_KEY = "";
      localStorage.removeItem('skyPulse_apiKey');
      apiKeyInput.value = "";
      apiModal.classList.add("hidden");
      
      const currentCity = appState.activeData ? appState.activeData.city : "London";
      fetchWeatherData(currentCity);
    });
  }

  if (closeErrorBtn) {
    closeErrorBtn.addEventListener("click", hideError);
  }

  // Initial App Load
  fetchWeatherData("London");
});

