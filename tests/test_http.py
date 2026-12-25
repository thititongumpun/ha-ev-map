"""The card's REST endpoints in a real Home Assistant instance."""
from unittest.mock import Mock, patch

import aiohttp
from pytest_homeassistant.common import MockConfigEntry
from yarl import URL

from custom_components.ha_ev_map.const import DOMAIN

KEY = "secret-tomtom-key"


async def _client(hass, hass_client):
    entry = MockConfigEntry(
        domain=DOMAIN,
        data={"tomtom_api_key": KEY, "location_entity": "person.me", "radius": 5000},
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    hass.states.async_set("person.me", "home", {"latitude": 13.75, "longitude": 100.5})
    return await hass_client()


async def test_search_error_does_not_contain_the_key(hass, hass_client):
    client = await _client(hass, hass_client)
    url = URL("https://api.tomtom.com/search/2/nearbySearch/.json").with_query(key=KEY)
    error = aiohttp.ClientResponseError(Mock(real_url=url), (), status=429, message="Too Many")
    assert KEY in str(error)  # what the endpoint used to answer with

    with patch(f"custom_components.{DOMAIN}.http.search_ev_stations_nearby", side_effect=error):
        resp = await client.get("/api/ha_ev_map/stations")

    assert resp.status == 502
    text = await resp.text()
    assert "429" in text
    assert KEY not in text


async def test_entity_override_is_limited_to_locations(hass, hass_client):
    client = await _client(hass, hass_client)
    resp = await client.get("/api/ha_ev_map/stations?entity=lock.front_door")
    assert resp.status == 400
