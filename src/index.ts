#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// Geocode a location using OpenStreetMap Nominatim
async function geocodeLocation(location: string): Promise<{ lat: number; lon: number; displayName: string }> {
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(location)}&format=json&limit=1`;
  
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'WeatherMCP/1.0 (Weather forecast MCP server)',
    },
  });

  if (!response.ok) {
    throw new Error(`Geocoding failed: ${response.statusText}`);
  }

  const data = await response.json();
  
  if (!data || data.length === 0) {
    throw new Error(`Location not found: ${location}`);
  }

  return {
    lat: parseFloat(data[0].lat),
    lon: parseFloat(data[0].lon),
    displayName: data[0].display_name,
  };
}

// Get weather forecast from Weather.gov API
async function getWeatherForecast(lat: number, lon: number) {
  // Step 1: Get grid point data
  const pointsUrl = `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`;
  
  const pointsResponse = await fetch(pointsUrl, {
    headers: {
      'User-Agent': 'WeatherMCP/1.0 (Weather forecast MCP server)',
    },
  });

  if (!pointsResponse.ok) {
    throw new Error(`Weather.gov API error: ${pointsResponse.statusText}`);
  }

  const pointsData = await pointsResponse.json();
  
  // Step 2: Get forecast using the forecast URL from points data
  const forecastUrl = pointsData.properties.forecast;
  
  const forecastResponse = await fetch(forecastUrl, {
    headers: {
      'User-Agent': 'WeatherMCP/1.0 (Weather forecast MCP server)',
    },
  });

  if (!forecastResponse.ok) {
    throw new Error(`Forecast fetch failed: ${forecastResponse.statusText}`);
  }

  const forecastData = await forecastResponse.json();
  
  return {
    location: {
      city: pointsData.properties.relativeLocation?.properties?.city || 'Unknown',
      state: pointsData.properties.relativeLocation?.properties?.state || 'Unknown',
    },
    office: pointsData.properties.gridId,
    forecast: forecastData.properties.periods,
  };
}

// Create MCP server
const server = new McpServer({
  name: "weather-mcp-server",
  version: "1.0.0",
});

// Register weather forecast tool
server.registerTool(
  "get_weather_forecast",
  {
    title: "Weather Forecast",
    description: "Get weather forecast for a city, state, or address in United States of America Only. Provide a location like 'San Francisco, CA' or 'New York' or '1600 Pennsylvania Ave, Washington DC'.",
    inputSchema: {
      location: z.string().describe("City name, state, or full address in United States of America Only (e.g., 'Seattle, WA', 'Miami', '123 Main St, Portland, OR')"),
    },
  },
  async ({ location }) => {
    if (!location) {
      throw new Error("Location is required");
    }

    try {
      // Step 1: Geocode the location
      const geocode = await geocodeLocation(location);
      
      // Step 2: Get weather forecast
      const weather = await getWeatherForecast(geocode.lat, geocode.lon);
      
      // Format the response
      let forecastText = `Weather Forecast for ${weather.location.city}, ${weather.location.state}\n`;
      forecastText += `Coordinates: ${geocode.lat.toFixed(4)}, ${geocode.lon.toFixed(4)}\n`;
      forecastText += `NWS Office: ${weather.office}\n\n`;
      
      // Add forecast periods
      for (const period of weather.forecast) {
        forecastText += `${period.name}:\n`;
        forecastText += `  Temperature: ${period.temperature}°${period.temperatureUnit}\n`;
        forecastText += `  Wind: ${period.windSpeed} ${period.windDirection}\n`;
        forecastText += `  ${period.shortForecast}\n`;
        forecastText += `  ${period.detailedForecast}\n\n`;
      }

      return {
        content: [
          {
            type: "text",
            text: forecastText,
          },
        ],
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return {
        content: [
          {
            type: "text",
            text: `Error getting weather forecast: ${errorMessage}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// Start the server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Weather MCP Server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
